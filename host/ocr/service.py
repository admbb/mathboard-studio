import os,sys,ssl,threading,json,traceback,io
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
os.chdir(Path(__file__).parent)
from PIL import Image
import numpy as np
import infer
lock=threading.Lock()
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def setup(self):
  super().setup()
  self.connection.settimeout(40)
 def ok(self):
  lan=self.server.server_port==5444
  origin=self.headers.get('Origin','')
  return (not lan or self.client_address[0].startswith('192.168.100.')) and self.headers.get('Host')==('192.168.100.82:5444' if lan else '127.0.0.1:5002') and origin==('https://192.168.100.82:5443' if lan else 'http://127.0.0.1:5000')
 def answer(self,status,**data):
  body=json.dumps(data).encode()
  self.send_response(status)
  self.send_header('Access-Control-Allow-Origin',self.headers.get('Origin',''))
  self.send_header('Access-Control-Allow-Methods','POST, OPTIONS')
  self.send_header('Access-Control-Allow-Headers','Content-Type, X-Cuts')
  self.send_header('Content-Type','application/json')
  self.send_header('Cache-Control','no-store')
  self.send_header('Content-Length',str(len(body)))
  self.end_headers();self.wfile.write(body)
 def do_OPTIONS(self):
  if self.ok():self.answer(200)
  else:self.send_error(403)
 def do_GET(self):
  if self.path=='/health':self.answer(200,model='UniMERNet Base',device=infer.device)
  else:self.send_error(404)
 def do_POST(self):
  if not self.ok() or self.path!='/recognize':return self.send_error(403)
  if not lock.acquire(False):return self.answer(429,error='识别服务繁忙，请稍后重试')
  try:
   size=int(self.headers['Content-Length'])
   if not 0<size<16000000:raise ValueError('图片过大，请先裁剪')
   im=Image.open(io.BytesIO(self.rfile.read(size)),formats=['PNG'])
   if im.width*im.height>12500000:raise ValueError('图片分辨率过高')
   # Horizontal separators are sent in the PNG query-independent cuts header.
   cuts=json.loads(self.headers.get('X-Cuts','[]'))
   if not isinstance(cuts,list) or len(cuts)>23 or any(type(v)!=int or not 0<v<im.height for v in cuts):raise ValueError('每次最多识别 24 行')
   bounds=[0]+sorted(set(cuts))+[im.height]
   img=np.array(im.convert('L'))
   rows=infer.predict([img[a:b] for a,b in zip(bounds,bounds[1:])])
   self.answer(200,lines=rows,device=infer.device)
  except ValueError as e:self.answer(400,error=str(e))
  except Exception:
   traceback.print_exc();self.answer(500,error='识别失败，请检查图片或缩小范围后重试')
  finally:lock.release()
if __name__=='__main__':
 infer.load()
 local=ThreadingHTTPServer(('127.0.0.1',5002),Handler)
 try:
  lan=ThreadingHTTPServer(('192.168.100.82',5444),Handler)
  ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain('../lan.crt','../lan.key')
  lan.socket=ctx.wrap_socket(lan.socket,server_side=True)
  threading.Thread(target=lan.serve_forever,daemon=True).start()
 except OSError:traceback.print_exc()
 local.serve_forever()

