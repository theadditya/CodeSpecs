import json
import os
import sys
import gdb

CONFIG = json.loads(os.environ.get("CODESPECS_GDB_CONFIG", "{}"))
TARGET_FILE = os.path.realpath(CONFIG.get("sourceFile", ""))
STDIN_FILE = CONFIG.get("stdinFile", "")
STDOUT_FILE = CONFIG.get("stdoutFile", "")
MAX_STEPS = int(CONFIG.get("maxSteps", 1200))
MAX_HEAP_NODES = 220

STEPS = []
TERMINATED_REASON = None
LAST_SIGNAL = None


def read_stdout_text():
    if not STDOUT_FILE or not os.path.exists(STDOUT_FILE):
        return ""
    try:
        with open(STDOUT_FILE, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except Exception:
        return ""


def strip_typedefs(t):
    try:
        return t.strip_typedefs()
    except Exception:
        return t


def is_user_frame(frame):
    if frame is None:
        return False
    try:
        sal = frame.find_sal()
        if not sal or not sal.symtab:
            return False
        return os.path.realpath(sal.symtab.fullname()) == TARGET_FILE
    except Exception:
        return False


def get_visualizer(val):
    try:
        return gdb.default_visualizer(val)
    except Exception:
        return None


def safe_str_from_char_ptr(val, max_len=128):
    try:
        addr = int(val)
        if addr == 0:
            return None
        s = val.string(length=max_len)
        return s
    except Exception:
        return None


def serialize_value(val, heap, visited_addrs, depth=0):
    if depth > 14 or len(heap) >= MAX_HEAP_NODES:
        return {"kind": "primitive", "type": "string", "value": "<depth/limit>"}

    try:
        if val.is_optimized_out:
            return {"kind": "uninitialized"}
    except Exception:
        pass

    t = strip_typedefs(val.type)
    code = t.code

    # References -> unwrap
    if code == gdb.TYPE_CODE_REF or (hasattr(gdb, "TYPE_CODE_RVALUE_REF") and code == gdb.TYPE_CODE_RVALUE_REF):
        try:
            return serialize_value(val.referenced_value(), heap, visited_addrs, depth)
        except Exception:
            return {"kind": "uninitialized"}

    # Check libstdc++ pretty printers first for STL types (vector, string, map, set, stack, queue, deque)
    if code == gdb.TYPE_CODE_STRUCT:
        tname = str(t.tag or t.name or str(t))
        viz = get_visualizer(val)
        if viz is not None:
            hint = None
            try:
                hint = viz.display_hint()
            except Exception:
                hint = None

            if hint == "string" or "basic_string" in tname:
                try:
                    s = viz.to_string()
                    return {"kind": "primitive", "type": "string", "value": str(s)}
                except Exception:
                    pass

            if hint == "array" or any(x in tname for x in ("std::vector", "std::deque", "std::list", "std::__cxx11::list", "std::stack", "std::queue")):
                try:
                    obj_id = f"stl:{int(val.address)}" if val.address else f"stl:{tname}:{len(heap)}"
                    if obj_id not in heap:
                        elements = []
                        heap[obj_id] = {
                            "id": obj_id,
                            "typeName": tname.replace("std::__cxx11::", "std::"),
                            "shape": "array",
                            "elements": elements,
                        }
                        if hasattr(viz, "children"):
                            for idx, (_k, child_val) in enumerate(viz.children()):
                                if idx >= 200:
                                    break
                                elements.append(serialize_value(child_val, heap, visited_addrs, depth + 1))
                    return {"kind": "ref", "id": obj_id}
                except Exception:
                    pass

            if hint == "map" or any(x in tname for x in ("std::map", "std::unordered_map")):
                try:
                    obj_id = f"stl:{int(val.address)}" if val.address else f"stl:{tname}:{len(heap)}"
                    if obj_id not in heap:
                        entries = []
                        heap[obj_id] = {
                            "id": obj_id,
                            "typeName": tname.replace("std::__cxx11::", "std::"),
                            "shape": "map",
                            "entries": entries,
                        }
                        if hasattr(viz, "children"):
                            items = [child_val for _k, child_val in viz.children()]
                            for i in range(0, min(len(items) - 1, 200), 2):
                                entries.append({
                                    "key": serialize_value(items[i], heap, visited_addrs, depth + 1),
                                    "value": serialize_value(items[i + 1], heap, visited_addrs, depth + 1),
                                })
                    return {"kind": "ref", "id": obj_id}
                except Exception:
                    pass

            if any(x in tname for x in ("std::set", "std::unordered_set")):
                try:
                    obj_id = f"stl:{int(val.address)}" if val.address else f"stl:{tname}:{len(heap)}"
                    if obj_id not in heap:
                        elements = []
                        heap[obj_id] = {
                            "id": obj_id,
                            "typeName": tname.replace("std::__cxx11::", "std::"),
                            "shape": "set",
                            "elements": elements,
                        }
                        if hasattr(viz, "children"):
                            for idx, (_k, child_val) in enumerate(viz.children()):
                                if idx >= 200:
                                    break
                                elements.append(serialize_value(child_val, heap, visited_addrs, depth + 1))
                    return {"kind": "ref", "id": obj_id}
                except Exception:
                    pass

    # Primitives
    if code == gdb.TYPE_CODE_BOOL:
        try:
            return {"kind": "primitive", "type": "bool", "value": bool(val)}
        except Exception:
            return {"kind": "uninitialized"}

    if code == gdb.TYPE_CODE_INT:
        try:
            # Handle char vs int
            if t.sizeof == 1 and ("char" in str(t)):
                iv = int(val)
                ch = chr(iv) if 32 <= iv <= 126 else f"\\x{iv:02x}"
                return {"kind": "primitive", "type": "char", "value": ch}
            return {"kind": "primitive", "type": "int", "value": int(val)}
        except Exception:
            return {"kind": "uninitialized"}

    if code == gdb.TYPE_CODE_FLT:
        try:
            return {"kind": "primitive", "type": "float", "value": round(float(val), 6)}
        except Exception:
            return {"kind": "uninitialized"}

    if code == gdb.TYPE_CODE_ENUM:
        try:
            return {"kind": "primitive", "type": "string", "value": str(val)}
        except Exception:
            return {"kind": "uninitialized"}

    # Pointer
    if code == gdb.TYPE_CODE_PTR:
        try:
            addr = int(val)
        except Exception:
            return {"kind": "uninitialized"}

        if addr == 0:
            return {"kind": "null"}

        target_t = strip_typedefs(t.target())
        # char* -> C string if valid
        if target_t.code == gdb.TYPE_CODE_INT and target_t.sizeof == 1 and "char" in str(target_t):
            s = safe_str_from_char_ptr(val)
            if s is not None:
                return {"kind": "primitive", "type": "string", "value": s}

        if target_t.code in (gdb.TYPE_CODE_FUNC, gdb.TYPE_CODE_VOID):
            return {"kind": "primitive", "type": "string", "value": f"0x{addr:x}"}

        addr_id = f"0x{addr:x}"
        if addr_id in visited_addrs or addr_id in heap:
            return {"kind": "ref", "id": addr_id}

        try:
            deref = val.dereference()
            # Probe readability
            _ = bytes(deref.bytes) if hasattr(deref, "bytes") else str(deref)
        except Exception:
            return {"kind": "uninitialized"}

        visited_addrs.add(addr_id)
        if target_t.code == gdb.TYPE_CODE_STRUCT:
            fields = {}
            heap[addr_id] = {
                "id": addr_id,
                "typeName": str(target_t.tag or target_t.name or "struct"),
                "shape": "struct",
                "address": addr_id,
                "fields": fields,
            }
            for f in target_t.fields():
                if not f.name or getattr(f, "artificial", False):
                    continue
                if getattr(f, "is_base_class", False):
                    continue
                try:
                    fval = deref[f.name]
                    fields[f.name] = serialize_value(fval, heap, visited_addrs, depth + 1)
                except Exception:
                    fields[f.name] = {"kind": "uninitialized"}
            return {"kind": "ref", "id": addr_id}
        else:
            # Pointer to primitive (e.g. int*)
            val_serialized = serialize_value(deref, heap, visited_addrs, depth + 1)
            heap[addr_id] = {
                "id": addr_id,
                "typeName": f"{str(target_t)}*",
                "shape": "struct",
                "address": addr_id,
                "fields": {"*": val_serialized},
            }
            return {"kind": "ref", "id": addr_id}

    # Fixed C Array (int arr[5] or 2D int dp[4][4])
    if code == gdb.TYPE_CODE_ARRAY:
        try:
            low, high = t.range()
            length = max(0, high - low + 1)
            # char[] string
            elem_t = strip_typedefs(t.target())
            if elem_t.code == gdb.TYPE_CODE_INT and elem_t.sizeof == 1 and "char" in str(elem_t):
                try:
                    s = val.string()
                    return {"kind": "primitive", "type": "string", "value": s}
                except Exception:
                    pass
            obj_id = f"arr:{int(val.address)}" if val.address else f"arr:{len(heap)}"
            if obj_id not in heap:
                elements = []
                heap[obj_id] = {
                    "id": obj_id,
                    "typeName": str(t),
                    "shape": "array",
                    "elements": elements,
                }
                for i in range(low, min(high + 1, low + 128)):
                    elements.append(serialize_value(val[i], heap, visited_addrs, depth + 1))
            return {"kind": "ref", "id": obj_id}
        except Exception:
            return {"kind": "uninitialized"}

    # Plain Struct / Stack-allocated struct
    if code == gdb.TYPE_CODE_STRUCT:
        # Handle std::stack / std::queue manually if pretty printer didn't match
        tname = str(t.tag or t.name or "struct")
        if ("std::stack" in tname or "std::queue" in tname):
            try:
                return serialize_value(val["c"], heap, visited_addrs, depth + 1)
            except Exception:
                pass
        addr_id = f"0x{int(val.address):x}" if val.address else f"struct:{len(heap)}"
        if addr_id not in heap:
            fields = {}
            heap[addr_id] = {
                "id": addr_id,
                "typeName": tname,
                "shape": "struct",
                "address": addr_id if addr_id.startswith("0x") else None,
                "fields": fields,
            }
            for f in t.fields():
                if not f.name or getattr(f, "artificial", False) or getattr(f, "is_base_class", False):
                    continue
                try:
                    fields[f.name] = serialize_value(val[f.name], heap, visited_addrs, depth + 1)
                except Exception:
                    fields[f.name] = {"kind": "uninitialized"}
        return {"kind": "ref", "id": addr_id}

    return {"kind": "primitive", "type": "string", "value": str(val)}


def capture_step(event_kind="step", error_info=None):
    try:
        gdb.execute("call (int)fflush(0)", to_string=True)
    except Exception:
        pass

    stack = []
    heap = {}
    visited_addrs = set()

    frame = gdb.newest_frame()
    user_frames = []
    while frame is not None and len(user_frames) < 32:
        if is_user_frame(frame):
            user_frames.append(frame)
        frame = frame.older()

    # Reverse so oldest (main) is index 0
    user_frames.reverse()
    active_line = 1
    for idx, f in enumerate(user_frames):
        sal = f.find_sal()
        line = sal.line if sal else 1
        if idx == len(user_frames) - 1:
            active_line = line
        fn_name = f.name() or "unknown"
        locals_map = {}
        try:
            block = f.block()
            while block is not None:
                for sym in block:
                    if not (sym.is_variable or sym.is_argument):
                        continue
                    if sym.name.startswith("__"):
                        continue
                    try:
                        val = sym.value(f)
                        locals_map[sym.name] = serialize_value(val, heap, visited_addrs, 0)
                    except Exception:
                        locals_map[sym.name] = {"kind": "uninitialized"}
                if block.function is not None:
                    break
                block = block.superblock
        except Exception:
            pass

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


def on_stop(event):
    global LAST_SIGNAL
    if isinstance(event, gdb.SignalEvent):
        LAST_SIGNAL = event.stop_signal


def main():
    global TERMINATED_REASON, LAST_SIGNAL
    gdb.events.stop.connect(on_stop)
    gdb.execute("set pagination off", to_string=True)
    gdb.execute("set print thread-events off", to_string=True)
    gdb.execute("set confirm off", to_string=True)
    for pattern in ("/usr/include/*", "/usr/lib/*"):
        try:
            gdb.execute(f"skip -gfi {pattern}", to_string=True)
        except Exception:
            pass

    gdb.execute("tbreak main", to_string=True)
    redir = ""
    if STDIN_FILE:
        safe_in = STDIN_FILE.replace("\\", "/")
        redir += f' < "{safe_in}"'
    if STDOUT_FILE:
        safe_out = STDOUT_FILE.replace("\\", "/")
        redir += f' > "{safe_out}" 2>&1'

    try:
        gdb.execute(f"run{redir}", to_string=True)
    except Exception as e:
        print("CODESPECS_TRACE:" + json.dumps({
            "schemaVersion": 1,
            "steps": [],
            "compileError": f"Failed to start program: {e}"
        }))
        return

    prev_depth = 0
    while len(STEPS) < MAX_STEPS:
        if LAST_SIGNAL and LAST_SIGNAL not in ("SIGTRAP", "SIGINT"):
            sal = gdb.selected_frame().find_sal() if gdb.selected_frame() else None
            err_line = sal.line if sal else 1
            capture_step("error", {
                "message": f"Process received signal {LAST_SIGNAL}",
                "signal": LAST_SIGNAL,
                "line": err_line,
            })
            break

        try:
            frame = gdb.selected_frame()
        except gdb.error:
            break

        # If we stepped outside user's source file, finish out back to user code
        guard = 0
        while frame is not None and not is_user_frame(frame) and guard < 20:
            guard += 1
            try:
                gdb.execute("finish", to_string=True)
                frame = gdb.selected_frame()
            except gdb.error:
                frame = None
                break

        if frame is None or not is_user_frame(frame):
            break

        # Determine stack depth for call/return labeling
        cur_depth = 0
        f_iter = frame
        while f_iter is not None:
            if is_user_frame(f_iter):
                cur_depth += 1
            f_iter = f_iter.older()

        ev = "call" if cur_depth > prev_depth else ("return" if cur_depth < prev_depth else "step")
        prev_depth = cur_depth
        capture_step(ev)

        LAST_SIGNAL = None
        try:
            gdb.execute("step", to_string=True)
        except gdb.error:
            break

    if len(STEPS) >= MAX_STEPS:
        TERMINATED_REASON = "step_limit"

    print("CODESPECS_TRACE:" + json.dumps({
        "schemaVersion": 1,
        "steps": STEPS,
        "truncatedReason": TERMINATED_REASON,
    }))


main()
