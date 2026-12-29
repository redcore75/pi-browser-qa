import subprocess,os,json,sys,threading,tempfile,pathlib,queue,hashlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
r=Path(__file__).resolve().parent.parent
steps=[("browser_qa_page",{"op":"open"}),("browser_qa_page",{"op":"observe"}),("browser_qa_record",{"op":"case","id":"Q1","result":"pass","evidence":"mock observation "+hashlib.sha256("건설 병력 정찰".encode()).hexdigest()[:12]}),("browser_qa_record",{"op":"pause","note":"mock test done"})]
requests=[]
class Server(BaseHTTPRequestHandler):
 def do_POST(self):
  body=json.loads(self.rfile.read(int(self.headers['Content-Length']))); names=[t['function']['name'] for t in body.get('tools',[])]; print('Model-visible tools',names,flush=True); requests.append(names)
  idx=len(requests)-1
  if idx<len(steps):
   name,args=steps[idx];delta={"role":"assistant","tool_calls":[{"index":0,"id":f"call_{idx}","type":"function","function":{"name":name,"arguments":json.dumps(args)}}]};reason="tool_calls"
  else:delta={"role":"assistant","content":"done"};reason="stop"
  self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
  for d,finish in [(delta,None),({},reason)]:
   data={"id":"test","object":"chat.completion.chunk","created":1,"model":"mock","choices":[{"index":0,"delta":d,"finish_reason":finish}]}
   self.wfile.write(('data: '+json.dumps(data)+'\n\n').encode())
  self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
 def log_message(self,*a):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=srv.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory(prefix='pi-browser-qa-rpc-') as temp:
 d=Path(temp);cfg=d/'config';cfg.mkdir();project=d/'project';project.mkdir()
 models={"providers":{"mock":{"baseUrl":f"http://127.0.0.1:{srv.server_port}/v1","apiKey":"mock","api":"openai-completions","models":[{"id":"mock","name":"Mock","reasoning":False,"input":["text"],"contextWindow":32768,"maxTokens":4096,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0}}]}}}
 (cfg/'models.json').write_text(json.dumps(models));(cfg/'settings.json').write_text(json.dumps({"defaultModel":"mock","defaultProvider":"mock","defaultThinkingLevel":"off","packages":[]}))
 env=dict(os.environ,PI_OFFLINE='1',PI_CODING_AGENT_DIR=str(cfg),BU_CDP_WS='ws://127.0.0.1:1/mock'); p=subprocess.Popen([str(r/'node_modules/.bin/pi'),'--mode','rpc','-e',str(r/'tests/fixtures/mock-harness.ts'),'-e',str(r/'extensions/index.ts')],cwd=project,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env)
 q=queue.Queue()
 def reader():
  for l in p.stdout:q.put(l)
 threading.Thread(target=reader,daemon=True).start()
 def send(x):p.stdin.write(json.dumps(x)+'\n');p.stdin.flush()
 try:
  send({"id":"setup","type":"prompt","message":"/bqa-setup https://example.test/"})
  while True:
   x=json.loads(q.get(timeout=15))
   if x.get('id')=='setup':break
  send({"id":"start","type":"prompt","message":"/bqa-start"})
  while True:
   x=json.loads(q.get(timeout=20))
   if x.get("type")=="extension_ui_request":
    print("UI",x.get("method"),x.get("message"),flush=True)
    if x.get("method")=="confirm":send({"type":"extension_ui_response","id":x["id"],"confirmed":True})
   if x.get("type") in ("tool_execution_end","agent_settled","error"): print(x.get("type"),x.get("toolName"),x.get("isError"),str(x.get("result",""))[:240],flush=True)
   if x.get("type")=="agent_settled":break
  s=json.loads((project/'.browser-qa/current.json').read_text());s=json.loads((project/'.browser-qa/runs'/s['id']/'state.json').read_text());print("FINAL",s['status'],s['reason'],s['cases'][0],flush=True)
  assert s['status']=='paused' and s['cases'][0]['result']=='pass'
  assert all(set(names)=={"browser_qa_page","browser_qa_record"} for names in requests)
  print("ACTUAL PI NESTED TOOL TEST PASS")
 finally:
  p.terminate();p.wait(timeout=10);print(p.stderr.read()[:2000])
srv.shutdown()
