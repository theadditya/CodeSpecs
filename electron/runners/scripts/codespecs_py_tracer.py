import io
import json
import os
import sys
from collections import deque

SOURCE_FILE = os.path.realpath(sys.argv[1])
MAX_STEPS = int(sys.argv[2]) if len(sys.argv) > 2 else 1200
MAX_HEAP_NODES = 220

STEPS = []
TRUNCATED_REASON = None
STDOUT_BUF = io.StringIO()
FRAME_STACK = []
NEXT_FRAME_SEQ = 0


class StepLimitReached(Exception):
    pass


def serialize_value(val, heap, seen, depth=0):
    if depth > 14 or len(heap) >= MAX_HEAP_NODES:
        return {"kind": "primitive", "type": "string", "value": "<limit>"}

    if val is None:
        return {"kind": "null"}
    if isinstance(val, bool):
        return {"kind": "primitive", "type": "bool", "value": val}
    if isinstance(val, int):
        return {"kind": "primitive", "type": "int", "value": val}
    if isinstance(val, float):
        return {"kind": "primitive", "type": "float", "value": round(val, 6)}
    if isinstance(val, str):
        return {"kind": "primitive", "type": "string", "value": val[:200]}

    obj_id = f"py:{id(val)}"
    if obj_id in seen or obj_id in heap:
        return {"kind": "ref", "id": obj_id}

    if isinstance(val, (list, tuple, deque)):
        seen.add(obj_id)
        elements = []
        tname = type(val).__name__
        heap[obj_id] = {
            "id": obj_id,
            "typeName": tname,
            "shape": "array",
            "elements": elements,
        }
        for i, item in enumerate(val):
            if i >= 200:
                break
            elements.append(serialize_value(item, heap, seen, depth + 1))
        return {"kind": "ref", "id": obj_id}

    if isinstance(val, dict):
        seen.add(obj_id)
        entries = []
        heap[obj_id] = {
            "id": obj_id,
            "typeName": "dict",
            "shape": "map",
            "entries": entries,
        }
        for i, (k, v) in enumerate(val.items()):
            if i >= 200:
                break
            entries.append({
                "key": serialize_value(k, heap, seen, depth + 1),
                "value": serialize_value(v, heap, seen, depth + 1),
            })
        return {"kind": "ref", "id": obj_id}

    if isinstance(val, set):
        seen.add(obj_id)
        elements = []
        heap[obj_id] = {
            "id": obj_id,
            "typeName": "set",
            "shape": "set",
            "elements": elements,
        }
        for i, item in enumerate(val):
            if i >= 200:
                break
            elements.append(serialize_value(item, heap, seen, depth + 1))
        return {"kind": "ref", "id": obj_id}

    # Custom class / object with __dict__ or __slots__
    if hasattr(val, "__dict__") or hasattr(val, "__slots__"):
        seen.add(obj_id)
        fields = {}
        heap[obj_id] = {
            "id": obj_id,
            "typeName": type(val).__name__,
            "shape": "struct",
            "fields": fields,
        }
        attrs = {}
        if hasattr(val, "__dict__"):
            attrs.update(val.__dict__)
        if hasattr(val, "__slots__"):
            for slot in val.__slots__:
                if hasattr(val, slot):
                    attrs[slot] = getattr(val, slot)
        for k, v in attrs.items():
            if str(k).startswith("__"):
                continue
            fields[str(k)] = serialize_value(v, heap, seen, depth + 1)
        return {"kind": "ref", "id": obj_id}

    return {"kind": "primitive", "type": "string", "value": repr(val)[:120]}


def is_skip_value(v):
    if callable(v):
        return True
    mod = getattr(type(v), "__module__", "")
    if type(v).__name__ == "module":
        return True
    if mod == "builtins" and isinstance(v, type):
        return True
    return False


def capture_snapshot(frame, event_kind, error_info=None):
    global TRUNCATED_REASON
    if len(STEPS) >= MAX_STEPS:
        TRUNCATED_REASON = "step_limit"
        raise StepLimitReached()

    heap = {}
    seen = set()
    stack = []

    # Collect user frames from oldest to newest
    frames = []
    cur = frame
    while cur is not None:
        if os.path.realpath(cur.f_code.co_filename) == SOURCE_FILE:
            frames.append(cur)
        cur = cur.f_back
    frames.reverse()

    for idx, f in enumerate(frames):
        fn_name = f.f_code.co_name
        if fn_name == "<module>":
            fn_name = "__main__"
        locals_map = {}
        for k, v in f.f_locals.items():
            if k.startswith("__") or is_skip_value(v):
                continue
            locals_map[k] = serialize_value(v, heap, seen, 0)
        stack.append({
            "frameId": f"{fn_name}:{idx}",
            "fnName": fn_name,
            "line": f.f_lineno,
            "locals": locals_map,
        })

    step_obj = {
        "index": len(STEPS),
        "line": frame.f_lineno,
        "event": event_kind,
        "stack": stack,
        "heap": heap,
        "stdout": STDOUT_BUF.getvalue(),
    }
    if error_info is not None:
        step_obj["error"] = error_info

    STEPS.append(step_obj)


def tracer(frame, event, arg):
    if os.path.realpath(frame.f_code.co_filename) != SOURCE_FILE:
        return None

    if event == "call":
        capture_snapshot(frame, "call")
        return tracer
    if event == "line":
        capture_snapshot(frame, "step")
        return tracer
    if event == "return":
        capture_snapshot(frame, "return")
        return tracer
    if event == "exception":
        exc_type, exc_val, _tb = arg
        capture_snapshot(frame, "error", {
            "message": f"{exc_type.__name__}: {exc_val}",
            "line": frame.f_lineno,
        })
        return tracer
    return tracer


def main():
    with open(SOURCE_FILE, "r", encoding="utf-8") as f:
        code = f.read()

    try:
        compiled = compile(code, SOURCE_FILE, "exec")
    except SyntaxError as e:
        print("CODESPECS_TRACE:" + json.dumps({
            "schemaVersion": 1,
            "steps": [],
            "compileError": f"SyntaxError (line {e.lineno}): {e.msg}",
        }))
        return

    env = {"__name__": "__main__", "__file__": SOURCE_FILE}
    old_stdout = sys.stdout
    sys.stdout = STDOUT_BUF
    try:
        sys.settrace(tracer)
        exec(compiled, env)
    except StepLimitReached:
        pass
    except Exception as e:
        pass
    finally:
        sys.settrace(None)
        sys.stdout = old_stdout

    print("CODESPECS_TRACE:" + json.dumps({
        "schemaVersion": 1,
        "steps": STEPS,
        "truncatedReason": TRUNCATED_REASON,
    }))


main()
