import http.server, functools, os
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js':'text/javascript', '.mjs':'text/javascript'}
    def end_headers(self):
        self.send_header('Cache-Control','no-store'); super().end_headers()
print('Open http://localhost:8000 in Chrome (Ctrl+C to stop)')
http.server.ThreadingHTTPServer(('127.0.0.1',8000), functools.partial(H, directory=os.path.dirname(os.path.abspath(__file__)))).serve_forever()
