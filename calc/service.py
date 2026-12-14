import uuid, asyncio, json, subprocess, sys, threading, time
from pathlib import Path
from typing import Literal
import uvicorn
import win32job as jobs
import win32api
import win32con
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, ValidationError, ConfigDict
from starlette.concurrency import run_in_threadpool

HERE = Path(__file__).resolve().parent
LAN = "192.168.100.82"
SLOTS = threading.BoundedSemaphore(2)
MEMORY = 384 * 1024 * 1024
TIMEOUT = 7
app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)


class Task(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    op: Literal[
        "exact",
        "approx",
        "simplify",
        "expand",
        "factor",
        "solve",
        "system",
        "domain",
        "trig",
        "diff",
        "integral",
        "limit",
        "sum",
        "series",
        "det",
        "inverse",
        "transpose",
        "rref",
        "eigen",
        "gcd",
        "lcm",
        "prime",
        "factorint",
        "choose",
        "permute",
        "verify",
        "steps",
    ]
    expr: str = Field(min_length=1, max_length=720)
    other: str = Field(default="", max_length=360)
    variables: str = Field(default="x", max_length=16)
    domain: Literal["real", "integer", "complex", "positive", "nonnegative"] = "real"
    lower: str = Field(default="", max_length=48)
    upper: str = Field(default="", max_length=48)
    direction: Literal["+", "-", "+-"] = "+-"
    order: int = Field(default=1, ge=1, le=12)
    digits: int = Field(default=12, ge=2, le=50)


def isolated(task, timeout=TIMEOUT):
    proc = None
    job = jobs.CreateJobObject(None, uuid.uuid4().hex)
    try:
        info = jobs.QueryInformationJobObject(
            job, jobs.JobObjectExtendedLimitInformation
        )
        info["BasicLimitInformation"].update(
            LimitFlags=jobs.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | jobs.JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | jobs.JOB_OBJECT_LIMIT_JOB_MEMORY
            | jobs.JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
            ActiveProcessLimit=1,
        )
        info["JobMemoryLimit"] = info["ProcessMemoryLimit"] = MEMORY
        jobs.SetInformationJobObject(job, jobs.JobObjectExtendedLimitInformation, info)
        proc = subprocess.Popen(
            [sys._base_executable, "-I", "-S", "-X", "utf8", str(HERE / "worker.py")],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            cwd=HERE,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        handle = win32api.OpenProcess(
            win32con.PROCESS_SET_QUOTA | win32con.PROCESS_TERMINATE, False, proc.pid
        )
        try:
            jobs.AssignProcessToJobObject(job, handle)
        finally:
            handle.Close()
        out, _ = proc.communicate(
            task.model_dump_json().encode() + b"\n", timeout=timeout
        )
        if proc.returncode or len(out) > 65536:
            return dict(status="limit", note="任务超出资源限制或计算进程异常退出")
        return json.loads(out)
    except subprocess.TimeoutExpired:
        return dict(status="timeout", note="计算超时，请简化表达式")
    finally:
        job.Close()
        if proc is not None:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            for io in (proc.stdin, proc.stdout):
                if io:
                    io.close()


def error(text, code=400):
    return JSONResponse({"status": "invalid", "note": text}, status_code=code)


@app.middleware("http")
async def local_only(request: Request, call_next):
    lan = request.scope["server"][1] == 5446
    host = LAN + ":5446" if lan else "127.0.0.1:5004"
    origin = "https://" + LAN + ":5443" if lan else "http://127.0.0.1:5000"
    if request.headers.get("host") != host or (
        lan and not request.client.host.startswith("192.168.100.")
    ):
        return error("仅允许本机或指定局域网", 403)
    if request.headers.get("origin") != origin and not (
        request.url.path == "/health" and not request.headers.get("origin")
    ):
        return error("请求来源不允许", 403)
    if request.method == "OPTIONS":
        res = Response(
            status_code=204,
            headers={
                "Access-Control-Allow-Methods": "POST, GET",
                "Access-Control-Allow-Headers": "Content-Type",
            },
        )
    else:
        res = await call_next(request)
    res.headers["Access-Control-Allow-Origin"] = origin
    res.headers["Cache-Control"] = "no-store"
    return res


@app.get("/health")
def health():
    return dict(service="MathBoard SymPy", slots=2, timeout=TIMEOUT, memoryMiB=384)


@app.post("/v1/calculate")
@app.post("/v1/steps")
async def compute(request: Request):
    if request.headers.get("content-type", "").split(";")[0] != "application/json":
        return error("需要 JSON 请求", 415)
    n = request.headers.get("content-length", "")
    if not n.isdigit() or len(n) > 5 or int(n) > 8192:
        return error("请求过长", 413)
    try:
        data = await asyncio.wait_for(request.body(), 2)
        if len(data) > 8192:
            return error("请求过长", 413)
        task = Task.model_validate_json(data)
        if request.url.path.endswith("/steps") and task.op != "steps":
            return error("步骤接口仅支持 steps")
    except (ValidationError, ValueError, asyncio.TimeoutError):
        return error("字段、长度或参数范围不正确", 422)
    if not SLOTS.acquire(False):
        return error("计算任务繁忙，请稍后重试", 429)
    try:
        start = time.perf_counter()
        result = await run_in_threadpool(isolated, task)
        result["ms"] = round((time.perf_counter() - start) * 1000)
        return result
    except Exception:
        return error("隔离计算进程不可用，请检查本机服务", 503)
    finally:
        SLOTS.release()


async def serve():
    common = dict(
        access_log=False,
        proxy_headers=False,
        limit_concurrency=24,
        timeout_keep_alive=4,
        log_level="warning",
    )
    local = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=5004, **common))
    lan = uvicorn.Server(
        uvicorn.Config(
            app,
            host=LAN,
            port=5446,
            ssl_certfile=str(HERE.parents[1] / "lan.crt"),
            ssl_keyfile=str(HERE.parents[1] / "lan.key"),
            **common,
        )
    )
    await asyncio.gather(local.serve(), lan.serve())


if __name__ == "__main__":
    asyncio.run(serve())
