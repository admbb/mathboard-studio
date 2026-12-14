import sys, json

# Parent attaches the Windows job before sending any request.
data = sys.stdin.buffer.readline(16385)
if not data:
    sys.exit(1)
from pathlib import Path

root = Path(__file__).resolve().parent
sys.path[:0] = [str(root), str(root / ".venv/Lib/site-packages")]
from engine import calculate, Unknown

try:
    result = calculate(json.loads(data))
except (Unknown, NotImplementedError) as exc:
    result = {
        "status": "unknown",
        "note": str(exc)
        if isinstance(exc, Unknown)
        else "暂无可靠的符号解，请人工核对",
        "latex": "",
    }
except (ValueError, ArithmeticError, TypeError, OverflowError) as exc:
    msg = str(exc)
    result = {
        "status": "invalid",
        "note": msg[:120]
        if any("\u4e00" <= c <= "\u9fff" for c in msg)
        else "输入无效，或运算在指定定义域无意义",
        "latex": "",
    }
except MemoryError:
    result = {"status": "limit", "note": "计算超出可用内存", "latex": ""}
except Exception:
    result = {"status": "unknown", "note": "此表达式暂不能可靠处理", "latex": ""}
print(json.dumps(result, allow_nan=False))
