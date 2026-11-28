import json
import os
import lldb

CONFIG = json.loads(os.environ.get("CODESPECS_LLDB_CONFIG") or os.environ.get("CODESPECS_GDB_CONFIG", "{}"))
TARGET_FILE = os.path.realpath(CONFIG.get("sourceFile", ""))
STDIN_FILE = CONFIG.get("stdinFile", "")
STDOUT_FILE = CONFIG.get("stdoutFile", "")
MAX_STEPS = int(CONFIG.get("maxSteps", 1200))
MAX_HEAP_NODES = 220

STEPS = []
TERMINATED_REASON = None


def read_stdout_text():
    if not STDOUT_FILE or not os.path.exists(STDOUT_FILE):
        return ""
    try:
        with open(STDOUT_FILE, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except Exception:
        return ""


def is_user_frame(frame):
    if not frame or not frame.IsValid():
        return False
    le = frame.GetLineEntry()
    if not le or not le.IsValid():
        return False
    fspec = le.GetFileSpec()
    if not fspec or not fspec.IsValid():
        return False
    full = fspec.fullpath
    if not full:
        return False
    return os.path.realpath(full) == TARGET_FILE


def serialize_value(val, heap, visited_addrs, depth=0):
    if depth > 14 or len(heap) >= MAX_HEAP_NODES:
        return {"kind": "primitive", "type": "string", "value": "<depth/limit>"}
    if not val or not val.IsValid():
        return {"kind": "uninitialized"}

    err = val.GetError()
    if err and err.Fail():
        return {"kind": "uninitialized"}

    sb_type = val.GetType().GetCanonicalType()
    if sb_type.IsReferenceType():
        val = val.Dereference()
        sb_type = val.GetType().GetCanonicalType()

    type_name = sb_type.GetName() or ""
    basic = sb_type.GetBasicType()

    # STL containers via LLDB synthetic children / summaries
    if "basic_string" in type_name or "std::string" in type_name or "std::__1::string" in type_name:
        summary = val.GetSummary()
        if summary is not None:
            text = summary.strip()
            if len(text) >= 2 and text[0] == '"' and text[-1] == '"':
                text = text[1:-1]
            return {"kind": "primitive", "type": "string", "value": text}

    if any(x in type_name for x in ("vector<", "deque<", "list<", "stack<", "queue<")):
        addr = val.GetLoadAddress()
        obj_id = f"stl:{addr}" if addr != lldb.LLDB_INVALID_ADDRESS else f"stl:{type_name}:{len(heap)}"
        if obj_id not in heap:
            elements = []
            heap[obj_id] = {
                "id": obj_id,
                "typeName": type_name.replace("std::__1::", "std::"),
                "shape": "array",
                "elements": elements,
            }
            for i in range(min(val.GetNumChildren(), 200)):
                elements.append(serialize_value(val.GetChildAtIndex(i), heap, visited_addrs, depth + 1))
        return {"kind": "ref", "id": obj_id}

    if any(x in type_name for x in ("map<", "unordered_map<")):
        addr = val.GetLoadAddress()
        obj_id = f"stl:{addr}" if addr != lldb.LLDB_INVALID_ADDRESS else f"stl:{type_name}:{len(heap)}"
        if obj_id not in heap:
            entries = []
            heap[obj_id] = {
                "id": obj_id,
                "typeName": type_name.replace("std::__1::", "std::"),
                "shape": "map",
                "entries": entries,
            }
            for i in range(min(val.GetNumChildren(), 200)):
                pair_val = val.GetChildAtIndex(i)
                k_val = pair_val.GetChildMemberWithName("first")
                v_val = pair_val.GetChildMemberWithName("second")
                if k_val.IsValid() and v_val.IsValid():
                    entries.append({
                        "key": serialize_value(k_val, heap, visited_addrs, depth + 1),
                        "value": serialize_value(v_val, heap, visited_addrs, depth + 1),
                    })
        return {"kind": "ref", "id": obj_id}

    if any(x in type_name for x in ("set<", "unordered_set<")):
        addr = val.GetLoadAddress()
        obj_id = f"stl:{addr}" if addr != lldb.LLDB_INVALID_ADDRESS else f"stl:{type_name}:{len(heap)}"
        if obj_id not in heap:
            elements = []
            heap[obj_id] = {
                "id": obj_id,
                "typeName": type_name.replace("std::__1::", "std::"),
                "shape": "set",
                "elements": elements,
            }
            for i in range(min(val.GetNumChildren(), 200)):
                elements.append(serialize_value(val.GetChildAtIndex(i), heap, visited_addrs, depth + 1))
        return {"kind": "ref", "id": obj_id}

    if basic == lldb.eBasicTypeBool:
        return {"kind": "primitive", "type": "bool", "value": val.GetValueAsUnsigned() != 0}

    if basic in (lldb.eBasicTypeChar, lldb.eBasicTypeSignedChar, lldb.eBasicTypeUnsignedChar):
        iv = val.GetValueAsSigned()
        ch = chr(iv) if 32 <= iv <= 126 else f"\\x{iv & 0xff:02x}"
        return {"kind": "primitive", "type": "char", "value": ch}

    if basic in (
        lldb.eBasicTypeShort, lldb.eBasicTypeUnsignedShort,
        lldb.eBasicTypeInt, lldb.eBasicTypeUnsignedInt,
        lldb.eBasicTypeLong, lldb.eBasicTypeUnsignedLong,
        lldb.eBasicTypeLongLong, lldb.eBasicTypeUnsignedLongLong,
    ):
        return {"kind": "primitive", "type": "int", "value": val.GetValueAsSigned()}

    if basic in (lldb.eBasicTypeFloat, lldb.eBasicTypeDouble, lldb.eBasicTypeLongDouble):
        try:
            return {"kind": "primitive", "type": "float", "value": round(float(val.GetValue()), 6)}
        except Exception:
            return {"kind": "uninitialized"}

    if sb_type.IsPointerType():
        addr = val.GetValueAsUnsigned()
        if addr == 0:
            return {"kind": "null"}
        pointee_type = sb_type.GetPointeeType().GetCanonicalType()
        if pointee_type.GetBasicType() in (lldb.eBasicTypeChar, lldb.eBasicTypeSignedChar):
            summary = val.GetSummary()
            if summary:
                text = summary.strip()
                if len(text) >= 2 and text[0] == '"' and text[-1] == '"':
                    text = text[1:-1]
                return {"kind": "primitive", "type": "string", "value": text}

        addr_id = f"0x{addr:x}"
        if addr_id in visited_addrs or addr_id in heap:
            return {"kind": "ref", "id": addr_id}

        deref = val.Dereference()
        if not deref.IsValid() or deref.GetError().Fail():
            return {"kind": "uninitialized"}

        visited_addrs.add(addr_id)
        if pointee_type.GetTypeClass() in (lldb.eTypeClassStruct, lldb.eTypeClassClass):
            fields = {}
            heap[addr_id] = {
                "id": addr_id,
                "typeName": pointee_type.GetName() or "struct",
                "shape": "struct",
                "address": addr_id,
                "fields": fields,
            }
            for i in range(deref.GetNumChildren()):
                child = deref.GetChildAtIndex(i)
                cname = child.GetName()
                if not cname or cname.startswith("__"):
                    continue
                fields[cname] = serialize_value(child, heap, visited_addrs, depth + 1)
            return {"kind": "ref", "id": addr_id}
        else:
            val_serialized = serialize_value(deref, heap, visited_addrs, depth + 1)
            heap[addr_id] = {
                "id": addr_id,
                "typeName": f"{pointee_type.GetName()}*",
                "shape": "struct",
                "address": addr_id,
                "fields": {"*": val_serialized},
            }
            return {"kind": "ref", "id": addr_id}

    if sb_type.IsArrayType():
        addr = val.GetLoadAddress()
        obj_id = f"arr:{addr}" if addr != lldb.LLDB_INVALID_ADDRESS else f"arr:{len(heap)}"
        if obj_id not in heap:
            elements = []
            heap[obj_id] = {
                "id": obj_id,
                "typeName": type_name,
                "shape": "array",
                "elements": elements,
            }
            for i in range(min(val.GetNumChildren(), 128)):
                elements.append(serialize_value(val.GetChildAtIndex(i), heap, visited_addrs, depth + 1))
        return {"kind": "ref", "id": obj_id}

    if sb_type.GetTypeClass() in (lldb.eTypeClassStruct, lldb.eTypeClassClass):
        addr = val.GetLoadAddress()
        addr_id = f"0x{addr:x}" if addr != lldb.LLDB_INVALID_ADDRESS else f"struct:{len(heap)}"
        if addr_id not in heap:
            fields = {}
            heap[addr_id] = {
                "id": addr_id,
                "typeName": type_name or "struct",
                "shape": "struct",
                "address": addr_id if addr_id.startswith("0x") else None,
                "fields": fields,
            }
            for i in range(val.GetNumChildren()):
                child = val.GetChildAtIndex(i)
                cname = child.GetName()
                if not cname or cname.startswith("__"):
                    continue
                fields[cname] = serialize_value(child, heap, visited_addrs, depth + 1)
        return {"kind": "ref", "id": addr_id}

    return {"kind": "primitive", "type": "string", "value": val.GetValue() or val.GetSummary() or ""}


def capture_step(thread, event_kind="step", error_info=None):
    stack = []
    heap = {}
    visited_addrs = set()

    user_frames = []
    for i in range(min(thread.GetNumFrames(), 32)):
        frame = thread.GetFrameAtIndex(i)
        if is_user_frame(frame):
            user_frames.append(frame)

    user_frames.reverse()
    active_line = 1
    for idx, frame in enumerate(user_frames):
        line = frame.GetLineEntry().GetLine() or 1
        if idx == len(user_frames) - 1:
            active_line = line
        fn_name = frame.GetFunctionName() or "unknown"
        locals_map = {}
        vars_list = frame.GetVariables(True, True, False, True)
        for v in vars_list:
            vname = v.GetName()
            if not vname or vname.startswith("__"):
                continue
            locals_map[vname] = serialize_value(v, heap, visited_addrs, 0)
        stack.append({
            "frameId": f"{fn_name}:{idx}",
            "fnName": fn_name,
            "line": line,
            "locals": locals_map,
        })

    step_obj = {
        "index": len(STEPS),
        "line": active_line,
        "event": event_kind,
        "stack": stack,
        "heap": heap,
        "stdout": read_stdout_text(),
    }
    if error_info is not None:
        step_obj["error"] = error_info
    STEPS.append(step_obj)


def run_codespecs():
    global TERMINATED_REASON
    debugger = lldb.debugger
    debugger.SetAsync(False)
    target = debugger.GetSelectedTarget()
    if not target or not target.IsValid():
        print("CODESPECS_TRACE:" + json.dumps({"schemaVersion": 1, "steps": [], "compileError": "No LLDB target."}))
        return

    bp = target.BreakpointCreateByName("main")
    launch_info = lldb.SBLaunchInfo(None)
    if STDIN_FILE:
        launch_info.AddOpenFileAction(0, STDIN_FILE, True, False)
    if STDOUT_FILE:
        launch_info.AddOpenFileAction(1, STDOUT_FILE, False, True)
        launch_info.AddOpenFileAction(2, STDOUT_FILE, False, True)

    err = lldb.SBError()
    process = target.Launch(launch_info, err)
    if not process or not process.IsValid() or err.Fail():
        print("CODESPECS_TRACE:" + json.dumps({
            "schemaVersion": 1,
            "steps": [],
            "compileError": f"Failed to start program: {err.GetCString()}"
        }))
        return

    bp.SetEnabled(False)
    prev_depth = 0
    while len(STEPS) < MAX_STEPS and process.GetState() == lldb.eStateStopped:
        thread = process.GetSelectedThread()
        reason = thread.GetStopReason()

        if reason in (lldb.eStopReasonSignal, lldb.eStopReasonException):
            sig_name = thread.GetStopDescription(128) or "SIGNAL"
            frame = thread.GetSelectedFrame()
            err_line = frame.GetLineEntry().GetLine() if is_user_frame(frame) else 1
            capture_step(thread, "error", {
                "message": f"Process stopped: {sig_name}",
                "signal": sig_name.split()[0],
                "line": err_line,
            })
            break

        frame = thread.GetSelectedFrame()
        guard = 0
        while not is_user_frame(frame) and guard < 20 and process.GetState() == lldb.eStateStopped:
            guard += 1
            thread.StepOut()
            frame = thread.GetSelectedFrame()

        if process.GetState() != lldb.eStateStopped or not is_user_frame(frame):
            break

        cur_depth = sum(1 for i in range(thread.GetNumFrames()) if is_user_frame(thread.GetFrameAtIndex(i)))
        ev = "call" if cur_depth > prev_depth else ("return" if cur_depth < prev_depth else "step")
        prev_depth = cur_depth
        capture_step(thread, ev)

        thread.StepInto()

    if len(STEPS) >= MAX_STEPS:
        TERMINATED_REASON = "step_limit"

    process.Kill()
    print("CODESPECS_TRACE:" + json.dumps({
        "schemaVersion": 1,
        "steps": STEPS,
        "truncatedReason": TERMINATED_REASON,
    }))
