"""A stand-in OpenAI-style engine for the tests: /v1/models and /v1/chat/completions, streamed or not, with usage.

It says it is a stand-in (owned_by: local-ai-tests), so only a copy of the app that is under test shows it: the copy in
use on the same machine never lists a test model or counts its tokens.

Usage: python3 fake_engine.py --host 127.0.0.1 --port 8080
Only the standard library, so a host recipe that runs it needs no packages.
"""
import json
import os
import socketserver
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL = "fake-engine"
STARTED = time.time()  # reported the way a real engine reports it, so the app can tell this engine from another
# Counted the way vLLM counts, and served on /metrics, so a container run of this has usage to read.
COUNTS = {"prompt_tokens_total": 0, "generation_tokens_total": 0, "request_success_total": 0}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))
        sys.stderr.flush()

    def send(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.split("?")[0] == "/v1/models":
            return self.send(200, {"object": "list", "data": [{"id": MODEL, "object": "model",
                              "owned_by": "local-ai-tests", "test_run": os.environ.get("LOCAL_AI_TEST_RUN")}]})
        if self.path == "/metrics":
            lines = ['vllm:%s{model_name="%s"} %d\n' % (k, MODEL, v) for k, v in COUNTS.items()]
            return self.send(200, ("".join(lines) + "process_start_time_seconds %r\n" % STARTED).encode(), "text/plain")
        self.send(404, {"error": "not found"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if self.path != "/v1/chat/completions":
            return self.send(404, {"error": "not found"})
        if not body.get("messages"):
            return self.send(400, {"error": "messages required"})
        n = max(1, min(int(body.get("max_tokens") or 16), 64))
        usage = {"prompt_tokens": 2000, "completion_tokens": n, "total_tokens": 2000 + n}
        COUNTS["prompt_tokens_total"] += 2000
        COUNTS["generation_tokens_total"] += n
        COUNTS["request_success_total"] += 1
        if not body.get("stream"):
            return self.send(200, {"id": "x", "object": "chat.completion", "model": MODEL, "usage": usage,
                                   "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok " * n}, "finish_reason": "stop"}]})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        # A request that says "timings" waits 0.5 s in a queue, then reports that reading its 2000 prompt tokens took
        # 0.1 s, as llama.cpp-style servers do. Any other request reports no timings.
        native = "timings" in json.dumps(body.get("messages"))
        time.sleep(0.5 if native else 0.05)
        for _ in range(n):
            self.wfile.write(b'data: ' + json.dumps({"choices": [{"index": 0, "delta": {"content": "ok "}}]}).encode() + b"\n\n")
            self.wfile.flush()
            time.sleep(0.01)  # far enough apart that tokens never arrive as one burst, which leaves nothing to time
        if (body.get("stream_options") or {}).get("include_usage"):
            last = {"choices": [], "usage": usage, **({"timings": {"prompt_n": 2000, "prompt_ms": 100.0}} if native else {})}
            self.wfile.write(b"data: " + json.dumps(last).encode() + b"\n\n")
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()
        self.close_connection = True


class Server(ThreadingHTTPServer):
    # http.server asks for the machine's full name between taking its port and listening on it, and never uses the
    # answer here. Where that question is slow to be answered, nothing is listening for as long as it takes.
    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


if __name__ == "__main__":
    host = sys.argv[sys.argv.index("--host") + 1] if "--host" in sys.argv else "127.0.0.1"
    port = int(sys.argv[sys.argv.index("--port") + 1])
    Server((host, port), Handler).serve_forever()
