"""Real HTTP integration test: four separate team sessions + TV + host."""
import base64,concurrent.futures,json,os,tempfile,subprocess,sys,unittest
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
ROOT=Path(__file__).resolve().parents[1]
Q=json.loads((Path(__file__).resolve().parents[1]/'themes'/'starter'/'questions.json').read_text(encoding='utf-8'));N=Q[2]['questions'][0]['number']
class Base(unittest.TestCase):
    options=('--demo',);key='dummy-never-sent'
    def setUp(self):
        import socket
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        self.base='http://127.0.0.1:'+str(port)
        self.proc=subprocess.Popen([sys.executable,'-c','import sys;sys.path.insert(0,sys.argv.pop(1));import game;game.DRAW_GAP=0;import server;server.main()',str(ROOT),'--theme','starter','--no-browser',*self.options,'--port',str(port),'--lan-ip','127.0.0.1'],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,text=True,env={**os.environ,'OPENAI_API_KEY':self.key})
        self.addCleanup(self.stop)
        for line in iter(self.proc.stdout.readline,''):
            if 'Host screen:' in line:self.host=line.split('#')[1].strip();break
        else:self.fail('Server failed')
        self.tokens=[self.req('/api/join',{'code':c})['token'] for c in self.state(self.host)['codes']]
    def stop(self):
        self.proc.terminate();self.proc.wait(timeout=5);self.proc.stdout.close()
    def req(self,path,data=None,token=None,raw=False):
        headers={'Content-Type':'application/json'}
        if token:headers['X-Clash-Token']=token
        with urlopen(Request(self.base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers),timeout=5) as r:
            b=r.read();return b if raw else json.loads(b)
    def state(self,token=None):return self.req('/api/state',token=token)
    def act(self,action,token=None,**data):
        if token is None:token=self.host
        k=self.state(token)['key'];return self.req('/api/action',{'action':action,'key':k,**data},token)['state']
class CohostTest(Base):
    def test_http_show(self):
        for path in ('/host','/tv','/team','/voice.js','/app.js','/style.css','/qr.js','/face.js','/signup','/signup.js','/api/jessica/photos','/api/rules','/jessica.jpg','/sound-1.wav','/sound-8.wav'):
            self.assertGreater(len(self.req(path,raw=True)),10)
        self.assertEqual(sum(t['joined'] for t in self.state()['teams']),4)
        for t in self.tokens:
            self.assertNotIn('codes',self.state(t));self.assertNotIn('question',self.state(t))
            with self.assertRaises(HTTPError):self.act('adjust',t,team=0,delta=1000)
        req=self.req('/api/jessica',{'state':'speaking','open':.7},self.host);self.assertTrue(req['ok'])
        with urlopen(self.base+'/api/jessica/stream',timeout=5) as r:self.assertEqual(json.loads(r.readline().decode()[6:]),['speaking',.7])
        one=lambda **d:self.req('/api/jessica',{'state':'on','open':0,**d},self.host)['owner']
        self.assertEqual(one(id='a',claim=True),'a');self.assertEqual(one(id='b',state='speaking'),'a')
        with urlopen(self.base+'/api/jessica/stream',timeout=5) as r:self.assertEqual(json.loads(r.readline().decode()[6:])[0],'on')
        self.assertEqual(one(id='b',claim=True),'b');self.assertEqual(one(id='a'),'b');one(id='',claim=True)
        for bad,token in (({'state':'speaking'},self.tokens[0]),({'state':'nonsense'},self.host)):
            with self.assertRaises(HTTPError):self.req('/api/jessica',bad,token)
        self.assertTrue(self.act('stage',on=True)['onstage']);self.act('stage',on=False)
        self.act('begin')
        with self.assertRaises(HTTPError):self.req('/photo/999',raw=True)
        while self.state()['draw']['shown']<self.state()['draw']['total']:self.act('draw_next')
        self.act('draw_finish');self.act('start_rounds');self.act('ready');self.act('open')
        expected=self.state()['key']
        def buzz(t):
            try: self.req('/api/action',{'action':'buzz','key':expected},t);return True
            except HTTPError:return False
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            results=list(ex.map(buzz,self.tokens))
        self.assertEqual(sum(results),1)
        self.assertEqual(self.state()['buzz'],results.index(True))
        self.act('verdict',correct=True)
        self.assertEqual(self.state()['answer'],Q[0]['questions'][0]['answer'])
        # Traverse remaining rounds without scoring omitted questions.
        s=self.act('next')
        while s['r']<2:
            s=self.act({'intro':'ready','ready':'skip','revealed':'next'}[s['phase']])
        self.act('ready');self.act('open')
        for t,v in zip(self.tokens,[N,N+1,N+3,10]):
            self.act('submit',t,value=v)
        self.assertNotIn('sub',self.state());self.assertNotIn('answer',self.state())
        s=self.act('reveal');self.assertEqual(s['results']['deltas'],{'0':300,'1':200,'2':100,'3':0})
        self.assertEqual(self.state()['answer'],N)
        self.act('reset',confirm='RESET')
        with self.assertRaises(HTTPError):self.state(self.tokens[0])
class SignupTest(Base):
    key=''
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.data=Path(d.name);self.options=('--no-ai','--data',d.name);super().setUp()  # on Windows an empty stdin looks like a keyboard, so never prompt
    def test_signup_without_a_cohost(self):
        jpg=b'\xff\xd8\xff'+b'0'*400_000;photo='data:image/jpeg;base64,'+base64.b64encode(jpg).decode()
        def code(*a,**k):
            try:self.req(*a,**k);return 200
            except HTTPError as e:return e.code
        me=self.req('/api/signup',dict(name='Ana',family='Diaz',age=34,photo=photo));self.assertEqual(set(me),{'id','name'})
        self.assertEqual(self.req('/photo/0',raw=True),jpg);mine=self.req('/api/signup?id='+me['id']);self.assertEqual((mine['family'],mine['age']),('Diaz',34))
        self.assertEqual(code('/api/signup?id=wrong'),404);self.assertEqual(code('/api/signup',dict(name='',family='x',age=3)),400);self.assertEqual(code('/api/signup',dict(name='Big',family='x',age=3,photo='x'*3_100_000)),413)
        public=json.dumps(self.state());self.assertIn('Ana',public);self.assertNotIn('Diaz',public);self.assertNotIn(me['id'],public)
        for path in ('/api/jessica/stream','/api/jessica/photos','/jessica.jpg','/data/show_state.json','/photo/../server.py'):self.assertEqual(code(path),404,path)
        self.assertEqual(code('/api/jessica',{'state':'on'},self.host),404);self.assertFalse(self.state(self.host)['voiceAvailable'])
        self.act('signup_open',on=False);self.assertEqual(code('/api/signup',dict(name='Bo',family='x',age=3)),400);self.assertEqual(code('/api/signup',dict(name='Bo',family='x',age=3),self.host),200)
        for action in ('remove','wipe','team_count','shuffle'):self.assertEqual(code('/api/action',{'action':action,'key':self.state()['key'],'id':me['id'],'confirm':'DELETE'},self.tokens[0]),400)
        self.act('wipe',confirm='DELETE');self.assertEqual(list((self.data/'photos').iterdir()),[]);self.assertEqual(code('/photo/0'),404)
if __name__=='__main__':unittest.main(verbosity=2)
