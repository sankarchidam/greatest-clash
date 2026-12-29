import sys, unittest, tempfile, threading, time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import base64,game,json,roster
from game import Game,RuleError,ROUNDS
game.DRAW_GAP=0
N=ROUNDS[2]['questions'][0]['number']
JPEG='data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8\xff'+b'0'*50).decode()
def theme(teams=4,**extra):return dict(title='Test Show',host='Robin',teams=[dict(name=f'Team {i}') for i in range(teams)],**extra)
def people(adults=7,young=7):
    return [dict(name=f'A{i}',group='adult',age=40,family='') for i in range(adults)]+[dict(name=f'Y{i}',group='young',age=10,family='') for i in range(young)]
def show(teams=4,path=None,players=None):
    """A show with exactly this many teams."""
    g=Game(path,theme(teams),people() if players is None else players);g.s.update(teams_wanted=teams,manual=False);g.arrange();return g
class GameTest(unittest.TestCase):
    def setUp(self): self.g=show()
    def a(self,action,team=None,**data):self.g.act(action,{'key':self.g.key(),**data},team)
    def move(self,player,team):self.g.act('move',{'key':self.g.key(),'player':player,'team':team})
    def pick(self,r,i=0):
        self.g.s.update(r=r,i=i)
        self.g.reset_question()
        self.a('open')
    def test_join_and_privacy(self):
        s=self.g.view('host');token=self.g.join(s['codes'][0]);self.assertEqual(self.g.team_for(token),0)
        public=self.g.view('public',0)
        self.assertNotIn('codes',public);self.assertNotIn('question',public)
        self.assertNotIn('secret',public);self.assertNotIn('wagers',public)
        self.assertNotIn(token,str(public))
        self.assertRaises(RuleError,self.a,'adjust',team=0,delta=100)
    def test_balanced_teams(self):
        """Sizes, adults and kids within one of each other for every mix, whatever the families look like."""
        spread=lambda v:max(v)-min(v)
        for adults,young,n in ((7,6,4),(7,7,4),(5,4,3),(2,10,4),(9,0,3),(12,12,6),(1,4,2)):
            players=people(adults,young)
            for k,p in enumerate(players):p.update(family=f'F{k%4}',age=p['age']+k)
            players.append(dict(players[0],name='Out',playing=False));g=show(n,players=players);seen=set()
            for _ in range(8):
                g.act('shuffle',{'key':g.key()});plan=g.s['plan'];seen.add(str(plan));self.assertEqual(sorted(sum(plan,[])),list(range(adults+young)))
                kids=[sum(p>=adults for p in x) for x in plan]
                for v in ([len(x) for x in plan],kids,[len(x)-k for x,k in zip(plan,kids)]):self.assertLessEqual(spread(v),1)
            self.assertGreater(len(seen),1)
        g.act('begin',{'key':g.key(),'quick':True});self.assertRaises(RuleError,g.act,'shuffle',{'key':g.key()})
    def test_families_are_mixed(self):
        clashes=lambda players,plan:sum(roster.family_key(players[a])==roster.family_key(players[b]) for t in plan for x,a in enumerate(t) for b in t[x+1:])
        # Four families of four can be split completely, even when typed in different ways.
        p=[dict(name=f'{f}{k}',family=[f,f.upper(),f' {f} ',f][k],age=(45,43,12,9)[k],group='adult' if k<2 else 'young',playing=True) for f in ('kim','diaz','shah','bell') for k in range(4)]
        for _ in range(15):self.assertEqual(clashes(p,roster.random_plan(p,4)),0)
        # A family of six on three teams: two each is the best possible, so three pairs.
        p=[dict(name=str(k),family='Big' if k<6 else f'x{k}',age=30,group='adult',playing=True) for k in range(9)]
        for _ in range(15):self.assertEqual(clashes(p,roster.random_plan(p,3)),3)
    def test_ages_are_balanced(self):
        p=[dict(name=str(k),family='',age=a,group='adult',playing=True) for k,a in enumerate((20,21,22,23,70,71,72,73))]
        for _ in range(15):
            means=[sum(p[i]['age'] for i in t)/4 for t in roster.random_plan(p,2)];self.assertLessEqual(abs(means[0]-means[1]),roster.CLOSE_ENOUGH)
    def test_biggest_show_is_quick(self):
        p=[dict(name=str(k),family=f'F{k%9}',age=5+k,group='adult' if k>13 else 'young',playing=True) for k in range(game.MAX_PLAYERS)]
        start=time.perf_counter();roster.random_plan(p,6);self.assertLess(time.perf_counter()-start,3)
    def test_signup(self):
        with tempfile.TemporaryDirectory() as d:
            g=Game(Path(d)/'state.json',theme(6));sign=lambda name='Ana',family='Diaz',age=30,**x:g.signup(dict(name=name,family=family,age=age,**x))
            for bad in (dict(name=' '),dict(name=None),dict(family=''),dict(age=0),dict(age=121),dict(age='30'),dict(age=True),dict(age=None),dict(photo='data:image/png;base64,AAAA'),dict(photo='data:image/jpeg;base64,AAAA'),dict(photo='data:image/jpeg;base64,!!'),dict(photo=7),dict(id='nope'),dict(id=5)):self.assertRaises(RuleError,sign,**bad)
            self.assertEqual(g.s['players'],[])
            a=sign(photo=JPEG);first=a['photo'];self.assertTrue((g.photos/first).is_file());self.assertEqual(a['group'],'adult')
            self.assertRaises(RuleError,sign,name=' ANA ');self.assertEqual(sign(name='Ben',age=17)['group'],'young')
            b=sign(id=a['id'],name='Anna',age=31,photo=JPEG);self.assertEqual((b['name'],len(g.s['players'])),('Anna',2));self.assertEqual([x.name for x in g.photos.iterdir()],[b['photo']])
            self.assertEqual(sign(id=a['id'],name='Anna')['photo'],b['photo'])
            for k in range(12):sign(name=f'P{k}',family=f'F{k%4}',age=8+4*k)
            self.assertEqual((len(g.s['teams']),len(g.s['cards'])),(4,4));self.assertEqual(sorted(sum(g.s['plan'],[])),list(range(14)))
            # Hand-made teams survive a late arrival and a removal.
            act=lambda action,**x:g.act(action,{'key':g.key(),**x});names=lambda:[{g.s['players'][i]['name'] for i in t} for t in g.s['plan']]
            act('swap',a=g.s['plan'][0][0],b=g.s['plan'][1][0]);was=names();sign(name='Late');now=names();self.assertEqual([x-{'Late'} for x in now],was);self.assertEqual(sum('Late' in x for x in now),1)
            act('remove',id=a['id']);self.assertEqual(names(),[x-{'Anna'} for x in now]);self.assertEqual(list(g.photos.iterdir()),[]);self.assertRaises(RuleError,act,'remove',id=a['id'])
            act('team_count',count=6);self.assertEqual(len(g.s['plan']),6)
            for bad in (1,7,-1,True,'3',None):self.assertRaises(RuleError,act,'team_count',count=bad)
            act('signup_open',on=False);self.assertRaises(RuleError,sign,name='Zed');g.signup(dict(name='Zed',family='Z',age=9),host=True);act('signup_open',on=True)
            sign(name='Pic',photo=JPEG);act('team_count',count=3);act('begin',quick=True);self.assertRaises(RuleError,sign,name='Too late');self.assertRaises(RuleError,act,'remove',id=g.s['players'][0]['id'])
            n=len(g.s['players']);act('reset',confirm='RESET');self.assertEqual((g.s['phase'],len(g.s['players'])),('lobby',n));self.assertEqual(len(list(g.photos.iterdir())),1)
            self.assertEqual(len(Game(Path(d)/'state.json',theme(6)).s['players']),n);self.assertEqual(len(Game(Path(d)/'state.json',theme(5)).s['players']),n)  # a changed theme keeps the people
            self.assertRaises(RuleError,act,'wipe');act('wipe',confirm='DELETE');self.assertEqual((g.s['players'],list(g.photos.iterdir())),([],[]));self.assertNotIn('Diaz',(Path(d)/'state.json').read_text())
    def test_personal_details_stay_private(self):
        g=show(players=[dict(p,family='Secretname',id=f'private-{i}') for i,p in enumerate(people())]);self.a=lambda a,**x:g.act(a,{'key':g.key(),**x})
        self.a('begin',quick=True)
        for v in (g.view(),g.view('public',0)):
            for word in ('Secretname','private-',"'age'","'group'"):self.assertNotIn(word,str(v))
        self.assertIn('Secretname',str(g.view('host')))
    def test_cohost_is_optional(self):
        self.assertFalse(self.g.view()['cohost']);self.assertRaises(RuleError,self.a,'stage',on=True)
        g=Game(theme=theme(),players=people(),cohost=True);g.act('stage',{'on':True});self.assertTrue(g.view()['onstage'])
    def test_buzzer_race_and_steal(self):
        self.pick(0);wins=[]
        barrier=threading.Barrier(4)
        def buzz(i):
            barrier.wait()
            try:self.a('buzz',team=i);wins.append(i)
            except RuleError:pass
        ts=[threading.Thread(target=buzz,args=(i,)) for i in range(4)]
        for t in ts:t.start()
        for t in ts:t.join()
        self.assertEqual(len(wins),1);winner=wins[0]
        self.a('verdict',correct=False);self.assertEqual(self.g.s['teams'][winner]['score'],-50)
        self.assertRaises(RuleError,self.a,'buzz',team=winner)
        other=(winner+1)%4;self.a('buzz',team=other);self.a('verdict',correct=True)
        self.assertEqual(self.g.s['teams'][other]['score'],ROUNDS[0]['questions'][0]['prizes'][1]); self.assertEqual(self.g.s['phase'],'revealed')  # a steal comes with the next clue
        self.assertRaises(RuleError,self.a,'verdict',correct=True)
    def test_crowd_grade(self):
        self.pick(1)
        for i in range(4):self.a('submit',team=i,value='clean room')
        self.assertEqual(self.g.s['phase'],'locked')
        self.assertRaises(RuleError,self.a,'reveal')
        for i in range(4):self.g.act('judge',{'key':self.g.key(),'team':i,'value':1})
        self.a('reveal');self.assertEqual([t['score'] for t in self.g.s['teams']],[300]*4)
    def test_estimate_ties(self):
        self.pick(2)
        for i,v in enumerate([N,N,N-1,10]):self.a('submit',team=i,value=v)
        self.assertNotIn('sub',self.g.view('public'));self.a('reveal')
        self.assertEqual([t['score'] for t in self.g.s['teams']],[300,300,100,0])
    def test_physical(self):
        self.pick(3,1);order=self.g.turn_order();self.assertEqual(order,[1,2,3,0]);scores=dict(enumerate([4,3,2,1]))
        judge=lambda t,v:self.g.act('judge',{'key':self.g.key(),'team':t,'value':v})
        for n,t in enumerate(order):
            self.assertEqual(self.g.turn_team(),t);self.assertRaises(RuleError,self.a,'next_turn')
            self.a('lock');self.assertRaises(RuleError,self.a,'reveal');self.assertRaises(RuleError,self.a,'next_turn')
            if n==0:
                self.assertRaises(RuleError,judge,order[1],5);judge(t,9);self.a('redo_turn');self.assertEqual(self.g.s['phase'],'open');self.a('lock')
            judge(t,scores[t])
            if n<3:self.a('next_turn')
        self.assertRaises(RuleError,self.a,'next_turn')
        self.a('reveal');self.assertEqual([t['score'] for t in self.g.s['teams']],[300,200,100,0])
    def test_clock_is_the_score(self):
        self.pick(3,0);self.g.s['deadline']-=37;self.a('lock');self.assertEqual(self.g.s['judges'],{'0':37})
        self.a('next_turn');self.g.s['deadline']=time.time()-1;self.g.tick();self.assertEqual(self.g.s['judges']['1'],60)
        self.a('next_turn');self.g.s['deadline']-=10;self.a('pause');self.a('lock');self.assertEqual(self.g.s['judges']['2'],10)
        self.a('next_turn');self.a('lock');self.a('reveal');self.assertEqual([t['score'] for t in self.g.s['teams']],[200,300,100,0])
    def test_bonus_wheel(self):
        slices=roster.load_wheel();kinds={x['type']:n for n,x in enumerate(slices)};lose=next(n for n,x in enumerate(slices) if x['points']<0)
        def land(i,n):
            self.a('wheel',team=None) if i is None else self.g.act('wheel',{'key':self.g.key(),'team':i})
            t=self.g.s['wheel']['team'];self.assertRaises(RuleError,self.a,'wheel_spin',team=(t+1)%4);self.a('wheel_spin',team=t)
            self.assertRaises(RuleError,self.a,'open');self.g.s['wheel'].update(index=n,at=time.time()-9);self.g.tick();return [x['score'] for x in self.g.s['teams']]
        self.g.reset_question();p=slices[kinds['points']]['points'] if slices[kinds['points']]['points']>0 else None
        self.assertEqual(land(2,0),[0,0,slices[0]['points'],0]);self.a('wheel_close')
        self.assertEqual(land(1,kinds['steal']),[0,100,0,0])
        self.assertEqual(land(1,lose),[0,50,0,0])
        self.assertEqual(land(3,kinds['dare']),[0,50,0,0]);self.assertRaises(RuleError,self.a,'open');self.assertRaises(RuleError,self.a,'wheel')
        self.a('wheel_dare',done=True);self.assertEqual(self.g.s['teams'][3]['score'],slices[kinds['dare']]['points']);self.assertRaises(RuleError,self.a,'wheel_dare',done=True)
        land(None,kinds['again']);self.a('open');self.assertIsNone(self.g.s['wheel']);self.assertRaises(RuleError,self.a,'wheel')
    def test_wheel_gift_and_card(self):
        g=self.g;slices=roster.load_wheel();at={x['type']:n for n,x in enumerate(slices)};score=lambda:[t['score'] for t in g.s['teams']]
        self.assertLessEqual(len(slices),12);self.assertIn(500,[x['points'] for x in slices])
        def land(i,kind):self.g.act('wheel',{'key':g.key(),'team':i});self.a('wheel_spin');g.s['wheel'].update(index=at[kind],at=time.time()-9);g.tick();return g.s['wheel']
        g.s.update(r=0,i=0);g.reset_question();self.assertFalse(land(0,'gift')['open']);g.s['teams'][0]['score']=70;w=land(0,'gift')
        self.assertTrue(w['open']);self.assertRaises(RuleError,self.a,'open');self.assertRaises(RuleError,self.a,'wheel_dare',done=True)
        for bad in (0,9,None,'double',True and 1.5,[1]):self.assertRaises(RuleError,self.a,'wheel_pick',choice=bad)
        self.assertRaises(RuleError,self.a,'wheel_pick',team=1,choice=2);self.a('wheel_pick',team=0,choice=2);self.assertEqual(score(),[0,0,70,0]);self.assertRaises(RuleError,self.a,'wheel_pick',choice=2)
        land(1,'card');self.assertEqual(score(),[0,100,70,0])
        self.a('card',team=3,card='double');self.assertFalse(land(3,'card')['open']);self.assertEqual(score()[3],100);self.assertIn('double',g.s['cards'][3])
        self.a('open');self.a('buzz',team=0);self.a('verdict',correct=True);land(3,'card');self.assertNotIn('double',g.s['cards'][3])
        g.s['cards'][3]={k:dict(key='old',target=0) for k in ('double','sabotage')};w=land(3,'card');self.assertEqual(w['choices'],['double','sabotage'])
        self.a('wheel_pick',team=3,choice='sabotage');self.assertEqual(list(g.s['cards'][3]),['double'])
        g.s['cards'][3]={k:dict(key='old',target=0) for k in ('double','sabotage')}
        last=len(ROUNDS[5]['questions'])-1;g.s.update(r=5,i=last);g.reset_question();self.assertEqual(g.returnable(3),['double','sabotage']);g.s['phase']='revealed';self.assertEqual(g.returnable(3),[])
    def test_jessica_knows_every_rule(self):
        r=roster.load_rules();flat=lambda v:' '.join(v).replace('’',"'")
        words={1:'one',5:'five',6:'six',10:'ten'}
        for x in ROUNDS:
            text=flat(r['rounds'][x['name']]);self.assertIn(x['name'],flat(r['show']))
            if x['name']!='60-Second Madness':self.assertRegex(text,r'\b'+words[len(x['questions'])]+r'\b')
            for q in x['questions']:
                if q['mode']=='physical':self.assertIn(q['prompt'].replace('’',"'").rstrip('!'),text)
        for name in ('Double Points','Triple Points','Sabotage'):self.assertIn(name,flat(r['cards']))
        for x in roster.load_wheel():self.assertTrue(any(l.startswith('Slice '+x['label']+':') and x['detail'] in l and (x['type']=='again' or str(abs(x['points'])) in l) for l in r['wheel']),x)
    def test_counter(self):
        i=next(i for i,q in enumerate(ROUNDS[3]['questions']) if q.get('count'));self.pick(3,i);g=self.g;order=g.turn_order()
        tap=lambda d=1,turn=None:self.a('count',delta=d,turn=g.s['turn'] if turn is None else turn)
        tap();tap();tap(3);tap(-1);self.assertEqual(g.s['judges'],{str(order[0]):4});self.assertEqual(g.view()['turns']['results'],{str(order[0]):4})
        for bad in (0,21,1.5,True,None):self.assertRaises(RuleError,tap,bad)
        with self.assertRaises(RuleError):self.a('count',team=order[0],delta=1,turn=0)
        self.a('lock');tap();self.assertEqual(g.s['judges'][str(order[0])],5);self.a('next_turn');self.assertRaises(RuleError,tap,1,0)
        tap(-1);self.assertEqual(g.s['judges'][str(order[1])],0);tap(2);self.a('redo_turn');self.assertNotIn(str(order[1]),g.s['judges']);self.a('lock');self.assertRaises(RuleError,self.a,'next_turn')
        self.pick(3,0);self.assertRaises(RuleError,tap)
    def test_private_lists_stay_private(self):
        i,q=next((i,q) for i,q in enumerate(ROUNDS[3]['questions']) if 'lists' in q);self.assertEqual(len(q['lists']),6)
        self.pick(3,i);self.assertIn('lists',self.g.view('host')['question']);self.assertNotIn(q['lists'][0][0],str(self.g.view())+str(self.g.view('public',1)))
    def test_votes(self):
        def play(votes,**card):
            self.g.s.update(r=4,i=0);self.g.reset_question()
            for t in self.g.s['teams']:t['score']=0
            if card:self.a('card',**card)
            self.a('open')
            for i,v in enumerate(votes):
                if v is not None:self.a('submit',team=i,value=v)
            if None in votes:self.a('lock')
            self.assertNotIn('sub',self.g.view());self.assertNotIn('winners',self.g.view());self.a('reveal')
            return self.g.view()['winners'],[t['score'] for t in self.g.s['teams']]
        self.assertEqual(play([5,5,2,5]),([5],[200,200,0,200]));self.assertEqual(play([5,2,5,2]),([2,5],[200]*4))
        self.assertEqual(play([1,2,3,4]),([],[0]*4));self.assertEqual(play([None]*4),([],[0]*4));self.assertEqual(play([None,0,0,None]),([0],[0,200,200,0]))
        self.assertEqual(play([5,5,2,5],team=1,card='double'),([5],[200,400,0,200]))
        self.pick(4);self.g.s['players'][3]['playing']=False
        for bad in (3,99,-1,'x',True,1.5):self.assertRaises(RuleError,self.a,'submit',team=0,value=bad)
        self.a('submit',team=0,value='4');self.assertRaises(RuleError,self.a,'submit',team=0,value=5)
    def test_emoji_clues(self):
        g=self.g;q=ROUNDS[0]['questions'][0];g.s.update(r=0,i=0);g.reset_question()
        def left(x):g.s['deadline']=time.time()+x;v=g.view();return len(v['emojis']),v['points']
        self.assertNotIn('emojis',g.view());self.a('open');self.assertNotIn('answer',g.view());self.assertEqual(g.view()['emojis'],q['emojis'][:1])
        self.assertEqual(left(29),(1,300));self.assertEqual(left(19),(2,200));self.assertEqual(left(29),(2,200))
        self.a('pause');g.s['remaining']=1;self.assertEqual(len(g.view()['emojis']),2);g.s['remaining']=18;self.a('resume')
        self.a('buzz',team=0);self.assertEqual(left(1),(2,200));self.a('verdict',correct=False);self.assertEqual(g.s['teams'][0]['score'],-50)
        self.assertEqual(left(9),(3,100));self.a('buzz',team=1);self.a('verdict',correct=True);self.assertEqual(g.s['teams'][1]['score'],100)
        self.assertEqual(g.view()['answer'],q['answer']);self.a('next');self.a('open');self.a('buzz',team=2);self.a('verdict',correct=True)
        self.assertEqual(g.s['teams'][2]['score'],300);self.assertEqual(len(g.view()['emojis']),3)
    def test_double_points(self):
        self.g.s.update(r=0,i=0);self.g.reset_question();pts=ROUNDS[0]['questions'][0]['points'];score=lambda:[t['score'] for t in self.g.s['teams']]
        self.a('card',team=0,card='double');self.assertRaises(RuleError,self.a,'card',team=0,card='double')
        self.a('open');self.assertRaises(RuleError,self.a,'card',team=1,card='double')
        self.a('buzz',team=0);self.a('verdict',correct=True);self.assertEqual(score(),[2*pts,0,0,0]);self.assertEqual(self.g.s['results']['deltas']['0'],2*pts)
        self.a('next');self.a('card',team=1,card='double');self.a('open');self.a('buzz',team=1);self.a('verdict',correct=False);self.assertEqual(score()[1],-50)
        self.g.s.update(r=2,i=0);self.g.reset_question();self.a('card',team=2,card='double');self.a('open')
        for i,v in enumerate([N+5,N+9,N+7,N]):self.a('submit',team=i,value=v)
        self.a('reveal');self.assertEqual(self.g.s['results']['deltas'],{'0':200,'1':0,'2':200,'3':300})
        self.g.s.update(r=6,i=0);self.g.reset_question();self.assertRaises(RuleError,self.a,'card',team=3,card='double')
    def test_triple_points(self):
        g=self.g;g.s.update(r=0,i=0);g.reset_question();top=ROUNDS[0]['questions'][0]['prizes'][0]
        self.a('card',team=0,card='triple');self.assertRaises(RuleError,self.a,'card',team=0,card='double');self.a('card',team=1,card='double');self.a('card',team=0,card='sabotage',target=3)
        self.a('open');self.a('buzz',team=0);self.a('verdict',correct=True);self.assertEqual(g.s['teams'][0]['score'],3*top);self.a('next')
        self.assertRaises(RuleError,self.a,'card',team=0,card='triple');self.a('card',team=2,card='triple');self.a('open');self.a('buzz',team=2);self.a('verdict',correct=False);self.assertEqual(g.s['teams'][2]['score'],-50)
        g.s.update(r=4,i=0);g.reset_question();self.a('card',team=3,card='triple');self.a('open')
        for i,v in enumerate([5,2,4,5]):self.a('submit',team=i,value=v)
        self.a('reveal');self.assertEqual(g.s['results']['deltas'],{'0':200,'1':0,'2':0,'3':600})
        g.s.update(r=6,i=0);g.reset_question()
        for c in ('double','triple','sabotage'):self.assertRaises(RuleError,self.a,'card',team=1,card=c,target=2)
    def test_sabotage(self):
        self.g.s.update(r=0,i=0);self.g.reset_question();play=lambda t,x:self.a('card',team=t,card='sabotage',target=x)
        for bad in (0,None,9,'1'):self.assertRaises(RuleError,play,0,bad)
        play(0,3);self.assertRaises(RuleError,play,1,2)
        self.a('open');self.assertRaises(RuleError,self.a,'buzz',team=3)
        for t in (0,1,2):self.a('buzz',team=t);self.a('verdict',correct=False)
        self.assertEqual(self.g.s['phase'],'locked');self.a('reveal');self.assertEqual(self.g.s['teams'][3]['score'],0);self.a('next')
        self.assertRaises(RuleError,play,0,1);play(1,2);self.a('skip');self.assertNotIn('sabotage',self.g.s['cards'][1])
        self.a('next');play(1,3);self.g.act('card_undo',{'key':self.g.key(),'team':1,'card':'sabotage'})
        self.assertRaises(RuleError,self.a,'card_undo',team=1);self.a('open');self.a('buzz',team=3)
        self.g.s.update(r=2,i=0);self.g.reset_question();self.assertRaises(RuleError,play,1,2)
    def test_rematch(self):
        x=theme(rematch=dict(champions='Team 3',score=6400,runner_up='Team 1'));g=Game(theme=x,players=people());self.assertEqual(g.view()['rematch'],dict(team=3,score=6400,runner_up=1))
        g.act('team_count',{'key':g.key(),'count':3});self.assertIsNone(g.view()['rematch']);self.assertIsNone(self.g.view()['rematch'])
        with self.assertRaises(roster.ConfigError):roster.parse_theme(theme(rematch=dict(champions='Nobody')))
    def test_every_theme_is_ready(self):
        self.addCleanup(roster.use,'starter')
        for name in roster.themes():
            roster.use(name);self.assertEqual(roster.check_theme(),[],name)
            self.assertNotRegex(json.dumps([roster.load_questions(),roster.load_rules(),roster.load_wheel(),roster.load_roast()]),r'\{(host|title)\}')
        self.assertRaises(roster.ConfigError,roster.use,'../tests')
    def test_theme_mistakes_are_explained(self):
        ok=dict(mode='buzz',prompt='Q',answer='A',points=100,seconds=10);bank=lambda **x:[dict(name='R',intro='I',questions=[{**ok,**x}])]
        roster.parse_questions(bank())
        for bad in (dict(mode='quiz'),dict(prompt=''),dict(answer=None),dict(points='100'),dict(seconds=0),dict(penalty=-5),dict(emojis=['a'],prizes=[1,2]),dict(mode='audio',sound='x.mp3'),dict(mode='crowd',board=[['a']]),dict(mode='estimate',number='4'),dict(mode='physical'),dict(mode='physical',unit='x',count=True),dict(mode='final')):
            with self.assertRaisesRegex(roster.ConfigError,'R, question 1',msg=bad):roster.parse_questions(bank(**bad))
        for bad in ([],{},[dict(name='R',intro='I',questions=[])]):self.assertRaises(roster.ConfigError,roster.parse_questions,bad)
        for bad in (dict(teams=[]),dict(teams=[dict(name='A'),dict(name='a')]),dict(teams=[dict(name='A',color='red'),dict(name='B')]),dict(theme(),colors=dict(accent='gold')),dict(theme(),adult_age='x')):self.assertRaises(roster.ConfigError,roster.parse_theme,bad)
    def test_words_are_filled_in(self):
        w=dict(host='the host',title='Show');self.assertEqual(roster.fill('{host} waits. {host} claps for {host} in {title}.',w),'The host waits. The host claps for the host in Show.')
    def test_family_privacy_and_matching(self):
        self.addCleanup(ROUNDS.__setitem__,4,ROUNDS[4]);ROUNDS[4]=dict(name='Know Your Teammate',intro='x',questions=[dict(mode='family',prompt='Dream car?',points=200,seconds=30)])
        self.pick(4);self.assertEqual(self.g.s['phase'],'secret')
        for i in range(4):self.a('submit',team=i,value='Lamborghini')
        self.assertNotIn('secret',self.g.view('public',0));self.a('open')
        for i,v in enumerate(['lamborghini','car','lamborghini!','house']):self.a('submit',team=i,value=v)
        self.g.act('judge',{'key':self.g.key(),'team':1,'value':True})
        self.a('reveal');self.assertEqual([t['score'] for t in self.g.s['teams']],[200,200,200,0])
        self.assertEqual(self.g.view()['secret']['0'],'Lamborghini')
    def test_audio(self):
        self.addCleanup(ROUNDS.__setitem__,5,ROUNDS[5]);ROUNDS[5]=dict(name='Audio Arena',intro='x',questions=[dict(mode='audio',prompt='What is it?',answer='Bell',sound='sound-7.wav',points=200,penalty=100,seconds=25)])
        self.pick(5);self.assertEqual(self.g.s['cue']['sound'],ROUNDS[5]['questions'][0]['sound'])
        self.a('replay');self.a('buzz',team=1);self.a('verdict',correct=False);self.assertEqual(self.g.s['teams'][1]['score'],-100)
    def test_final_wager(self):
        for t in self.g.s['teams']:t['score']=500
        self.pick(6);self.assertNotIn('prompt',self.g.view('public',0))
        self.assertRaises(RuleError,self.a,'submit',team=0,value=501)
        for i in range(4):self.a('submit',team=i,value=250)
        self.assertNotIn('wagers',self.g.view('public',2));self.assertNotIn('prompt',self.g.view())
        self.a('open');self.assertIn('prompt',self.g.view())
        for i,v in enumerate([ROUNDS[6]['questions'][0]['answer'].lower(),'oxygen',ROUNDS[6]['questions'][0]['aliases'][0].upper(),'argon']):self.a('submit',team=i,value=v)
        self.a('reveal');self.assertEqual([t['score'] for t in self.g.s['teams']],[750,250,750,250])
        self.a('next');self.assertEqual(self.g.s['phase'],'finished')
    def test_pause_timeout_and_persistence(self):
        with tempfile.TemporaryDirectory() as d:
            self.g=show(path=Path(d)/'state.json');self.pick(0);self.a('pause')
            self.assertRaises(RuleError,self.a,'buzz',team=0)
            self.a('resume');self.g.s['deadline']=time.time()-1;self.g.tick();self.assertEqual(self.g.s['phase'],'locked')
            self.a('reveal');loaded=Game(Path(d)/'state.json',theme());self.assertEqual(loaded.s['phase'],'revealed')
    def draw(self):
        self.a('begin')
        while self.g.s['draw']['shown']<len(self.g.s['draw']['order']):self.a('draw_next')
        self.a('draw_finish')
    def test_reveal_hides_the_future(self):
        self.move(0,-1);self.a('begin');self.a('draw_next')
        for v in (self.g.view(),self.g.view('host')):
            self.assertNotIn('order',v['draw']);self.assertEqual(sum(len(t['players']) for t in v['teams']),1)
        self.assertNotIn('codes',self.g.view())
        self.assertRaises(RuleError,self.a,'draw_finish')
        while self.g.s['draw']['shown']<13:self.a('draw_next')
        self.a('draw_finish');self.assertIn('codes',self.g.view())
        self.assertNotIn(0,[p for t in self.g.s['teams'] for p in t['players']])
        self.a('lobby');self.assertEqual(sum(map(len,self.g.s['plan'])),13)
    def test_stray_commas_are_forgiven(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'c.json';f.write_text('{"a": ["x,]", "y",], }');self.assertEqual(roster.read_json(f),{'a':['x,]','y']})
            f.write_text('{"teams": [}');self.assertRaises(roster.ConfigError,roster.read_json,f)
    def test_rules_cover_every_round(self):
        r=roster.load_rules();self.assertEqual(list(r['rounds']),[x['name'] for x in ROUNDS])
        self.assertTrue(r['show'] and all(r['rounds'].values()))
    def test_swap_and_move(self):
        p=self.g.s['plan'];a,b=p[0][0],p[1][0]
        self.a('swap',a=a,b=b);p=self.g.s['plan'];self.assertIn(b,p[0]);self.assertIn(a,p[1])
        self.move(a,-1);self.assertFalse(self.g.s['players'][a]['playing'])
        self.a('swap',a=a,b=b);self.assertIn(a,self.g.s['plan'][0]);self.assertFalse(self.g.s['players'][b]['playing'])
        self.move(b,2);self.draw();self.a('start_rounds')
        self.g.s.update(r=3,i=0);self.g.reset_question();t=self.g.s['teams'];spot=self.g.s['spot']['0'];other=t[1]['players'][0]
        self.g.s['teams'][0]['score']=70;self.a('swap',a=spot,b=other)
        self.assertIn(self.g.s['spot']['0'],self.g.s['teams'][0]['players']);self.assertEqual(self.g.s['teams'][0]['score'],70)
        self.a('open');self.assertRaises(RuleError,self.a,'swap',a=spot,b=other)
        self.assertRaises(RuleError,self.move,0,0)
    def test_lobby_changes_survive_restart(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'state.json';self.g=show(path=f);self.move(0,3);plan=self.g.s['plan'];self.assertEqual(Game(f,theme()).s['plan'],plan)
    def test_reveal_matches_the_lobby(self):
        for quick in (False,True):
            self.g=show();want=[set(t) for t in self.g.s['plan']];self.assertNotIn('plan',self.g.view())
            if quick:self.a('begin',quick=True)
            else:self.draw()
            self.assertEqual([set(t['players']) for t in self.g.s['teams']],want);self.assertEqual(self.g.s['phase'],'drawn')
    def test_auto_draw(self):
        self.a('begin');self.a('draw_auto')
        for _ in range(20):self.g.s['draw']['at']=0;self.g.tick()
        self.assertEqual(self.g.s['draw']['shown'],14);self.assertFalse(self.g.s['draw']['auto'])
    def test_spotlight_rotates(self):
        self.draw();self.a('start_rounds');turns=[]
        for i in range(3):
            self.g.s.update(r=3,i=i);self.g.reset_question();turns.append(dict(self.g.s['spot']))
        for i,t in enumerate(self.g.s['teams']):
            picked=[x[str(i)] for x in turns];self.assertEqual(len(set(picked)),3);self.assertLessEqual(set(picked),set(t['players']))
    def test_other_team_counts(self):
        for n in (2,3,6):
            self.g=show(n);self.pick(2)
            for i in range(n):self.a('submit',team=i,value=N+i)
            self.assertEqual(self.g.s['phase'],'locked');self.a('reveal')
            self.assertEqual([t['score'] for t in self.g.s['teams']],[300,200,100,0,0,0][:n])
    def test_full_progression(self):
        self.draw();self.a('start_rounds')
        for r,round_ in enumerate(ROUNDS):
            self.assertEqual(self.g.s['phase'],'intro');self.a('ready')
            for i,q in enumerate(round_['questions']):
                self.assertEqual(self.g.s['phase'],'ready');self.a('open')
                if q['mode'] in ('family','final'):
                    self.a('lock');self.a('open')
                self.a('lock')
                if q['mode']=='physical':
                    for n,t in enumerate(self.g.turn_order()):
                        self.g.act('judge',{'key':self.g.key(),'team':t,'value':0})
                        if n<3:self.a('next_turn');self.a('lock')
                self.a('reveal');self.a('next')
        self.assertEqual(self.g.s['phase'],'finished')
if __name__=='__main__':unittest.main(verbosity=2)
