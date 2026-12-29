import subprocess,os,json,sys,threading,tempfile,pathlib,queue,hashlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
r=Path(__file__).resolve().parent.parent
steps=[("browser_qa_page",{"op":"open"}),("browser_qa_page",{"op":"observe"}),("browser_qa_record",{"op":"case","id":"Q1","result":"pass","evidence":"mock observation "+hashlib.sha256("건설 병력 정찰".encode()).hexdigest()[:12]}),("browser_qa_record",{"op":"pause","note":"mock test done"})]
# 두 번째 요청: 문장으로 부탁하면 모델이 browser_qa_start 를 부르고, 확인 뒤 QA 가 시작된다.
ASK=len(steps)+1
steps+=[None,("browser_qa_start",{"url":"https://example.test/","restart":True,"goals":[{"title":"문장 요청 확인","expected":"첫 화면이 표시된다"}]}),*steps]
# 세 번째 요청: 멈춘 실행을 문장으로 이어 간다. 새 실행을 만들지 않고 확인 창도 띄우지 않는다.
steps[-2]=("browser_qa_record",{"op":"note","note":"waiting for login"})
RESUME=len(steps)+1
steps+=[None,("browser_qa_resume",{}),("browser_qa_page",{"op":"open"}),("browser_qa_page",{"op":"observe"}),steps[2],steps[3]]
requests=[]
class Server(BaseHTTPRequestHandler):
 def do_POST(self):
  body=json.loads(self.rfile.read(int(self.headers['Content-Length']))); names=[t['function']['name'] for t in body.get('tools',[])]; print('Model-visible tools',names,flush=True); requests.append(names)
  idx=len(requests)-1
  if idx<len(steps) and steps[idx]:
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
 env=dict({k:v for k,v in os.environ.items() if k!='BROWSER_QA_LANG'},PI_OFFLINE='1',PI_CODING_AGENT_DIR=str(cfg),BU_CDP_WS='ws://127.0.0.1:1/mock'); p=subprocess.Popen([str(r/'node_modules/.bin/pi'),'--mode','rpc','-e',str(r/'tests/fixtures/mock-harness.ts'),'-e',str(r/'extensions/index.ts')],cwd=project,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env)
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
  first=s['id'];confirms=0;settled=0
  send({"id":"ask","type":"prompt","message":"https://example.test/ 첫 화면이 나오는지 테스트해줘"})
  while settled<2:
   x=json.loads(q.get(timeout=20))
   if x.get("type")=="extension_ui_request" and x.get("method")=="confirm":
    confirms+=1;print("UI confirm",x.get("message"),flush=True);send({"type":"extension_ui_response","id":x["id"],"confirmed":True})
   if x.get("type")=="agent_settled":settled+=1
  s=json.loads((project/'.browser-qa/current.json').read_text());s=json.loads((project/'.browser-qa/runs'/s['id']/'state.json').read_text());print("ASK FINAL",s['status'],s['reason'],s['cases'],flush=True)
  assert s['id']!=first and confirms==1
  assert s['status']=='paused' and [(c['title'],c['result']) for c in s['cases']]==[("문장 요청 확인","pending")]
  second=s['id'];settled=0
  send({"id":"resume","type":"prompt","message":"로그인 했어"})
  while settled<2:
   x=json.loads(q.get(timeout=20))
   assert not (x.get("type")=="extension_ui_request" and x.get("method")=="confirm")
   if x.get("type")=="agent_settled":settled+=1
  s=json.loads((project/'.browser-qa/current.json').read_text());s=json.loads((project/'.browser-qa/runs'/s['id']/'state.json').read_text());print("RESUME FINAL",s['id']==second,s['status'],s['cases'][0]['result'],flush=True)
  assert s['id']==second and s['cases'][0]['result']=='pass' and "browser_qa_resume" in requests[RESUME]
  assert "browser_qa_start" in requests[ASK]
  assert all(set(names)=={"browser_qa_page","browser_qa_record"} for i,names in enumerate(requests) if i not in (ASK,RESUME))
  print("ACTUAL PI NESTED TOOL TEST PASS")
 finally:
  p.terminate();p.wait(timeout=10);err=p.stderr.read();print(err[:2000])
 # 실제 Pi 가 하네스 파일을 읽어 데몬을 먼저 띄우고, 연결할 때만 주소를 바꾼다. 같은 세션에서는 한 번만 한다.
 tabs=[l for l in err.splitlines() if l.startswith('NEW_TAB')]
 assert tabs[0]=='NEW_TAB ws=ws://[::ffff:7f00:1]:1/mock daemon=ws://127.0.0.1:1/mock',tabs
 print("PROFILE BYPASS PASS")
srv.shutdown()
