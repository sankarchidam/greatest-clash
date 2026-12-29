"""Authoritative local game state. Python 3.9+, standard library."""
import base64, copy, hashlib, json, math, re, secrets, threading, time, os
from pathlib import Path
import roster
ROOT=Path(__file__).resolve().parent
ROUNDS=roster.load_questions()
def reload_questions(): ROUNDS[:]=roster.load_questions()
DRAW_GAP=2.2      # shortest time between reveals, so the TV animation can land
AUTO_EXTRA=0.8    # auto-reveal shows one player every DRAW_GAP + AUTO_EXTRA = 3 seconds
SPIN_SECONDS=5.5  # how long the bonus wheel turns
SPOTLIGHT=('physical','family')  # modes where one spotlight player represents each team
CARDS=('double','triple','sabotage')  # each team may play each card once per show
MAX_PLAYERS=60
MAX_PHOTO=2_000_000  # bytes; the sign-up page sends far less
class RuleError(Exception): pass
def need(ok,msg):
    if not ok: raise RuleError(msg)
def norm(s): return re.sub(r'[^a-z0-9]+',' ',str(s).lower()).strip()
def num(v, maxval=1e12):
    need(not isinstance(v,bool),'Enter a number.')
    try: n=float(v)
    except (ValueError,TypeError,OverflowError): raise RuleError('Enter a number.')
    need(math.isfinite(n) and 0<=n<=maxval,'Number out of range.')
    return int(n) if n.is_integer() else n
def intnum(v,limit=100000):
    n=num(v,limit); need(isinstance(n,int),'Enter a whole number.'); return n
def txt(v):
    need(isinstance(v,str) and 0<len(v.strip())<=220,'Enter a short answer (max 220 characters).')
    return v.strip()
def match(s, answers):
    return norm(s) in [norm(a) for a in answers]
def rank_scores(values, descending=False):
    valid=[x for x in values if x is not None]
    return [0 if v is None else ([300,200,100]+[0]*len(values))[sum((x>v if descending else x<v) for x in valid)] for v in values]

class Game:
    def __init__(self,path=None,theme=None,players=None,cohost=False):
        """path: where to save the show (photos go in a folder beside it). theme: a parsed theme, for tests."""
        self.path=Path(path) if path else None; self.lock=threading.RLock(); self.given=theme; self.cohost=cohost
        self.photos=self.path.parent/'photos' if self.path else None
        self.s=self.fresh(players)
        if self.path and self.path.exists():
            try:
                old=json.loads(self.path.read_text(encoding='utf-8')); need(old.get('format')==3,'Incompatible save')
                if old['theme_name']!=self.s['theme_name'] or (old['phase']=='lobby' and old['theme_id']!=self.s['theme_id']):
                    self.s=self.fresh(old['players'],old['signup_open']); return  # new or edited theme: keep the people, start a new show
                self.s=old; self.s['draw']['auto']=False
                if self.s['deadline']: self.s['remaining']=max(0,self.s['deadline']-time.time()); self.s['deadline']=0; self.s['paused']=True
            except Exception as e: print('Could not restore saved game:',e)
    def fresh(self,players=None,signup_open=True):
        """A new show. The people who signed up stay; everything else starts again."""
        theme=roster.parse_theme(self.given) if self.given else roster.load_theme()
        s=dict(format=3,rev=0,epoch=secrets.token_hex(6),r=0,i=0,phase='lobby',deadline=0,paused=False,remaining=0,
            theme=theme,theme_name=roster.DIR.name,theme_id=hashlib.sha256(json.dumps(theme).encode()).hexdigest(),
            teams=[],players=[self.person(p) for p in players or []],plan=[],signup_open=signup_open,manual=False,teams_wanted=0,
            draw=dict(order=[],shown=0,auto=False,at=0),spot={},spot_used={},
            buzz=None,excluded=[],sub={},secret={},wagers={},judges={},results=None,history=[],cue={'id':0,'type':'none'},notice='',onstage=False,wheel=None,cards=[],turn=None,clues=0)
        self.arrange(s); return s
    # ---- Sign-up ----
    @staticmethod
    def person(p):
        return dict(id=p.get('id') or secrets.token_urlsafe(16),name=p['name'],family=p.get('family') or '',age=p.get('age') or 0,group=p['group'],photo=p.get('photo') or '',
            face=p.get('face') or dict(x=50,y=50,zoom=1),playing=p.get('playing',True))
    def arrange(self,s=None):
        """Fit the number of teams to the people. Reshuffle, unless the host has already moved someone by hand."""
        s=s or self.s;options=s['theme']['teams'];had=len(s['teams'])
        n=s['teams_wanted'] or (had if s['manual'] else roster.suggested_teams(s['players'],len(options)))
        del s['teams'][n:]
        while len(s['teams'])<n:
            code=roster.new_code()
            while code in [t['code'] for t in s['teams']]: code=roster.new_code()
            s['teams'].append(dict(options[len(s['teams'])],score=0,code=code,token=secrets.token_urlsafe(24),joined=False,players=[]))
        s['cards']=[{} for _ in s['teams']]
        if n!=had: s['manual']=False
        if not s['manual']: s['plan']=roster.random_plan(s['players'],n)
    def player_by_id(self,pid):
        return next((i for i,p in enumerate(self.s['players']) if isinstance(pid,str) and secrets.compare_digest(p['id'].encode(),pid.encode())),None)
    def signup(self,d,host=False):
        """Add a person, or change one when the private id from an earlier sign-up is given."""
        clean=lambda v,most:re.sub(r'\s+',' ',v if isinstance(v,str) else '').strip()[:most]
        name=clean(d.get('name'),24);family=clean(d.get('family'),40);age=d.get('age')
        need(name,'Enter a first name.');need(family,'Enter a family name.')
        need(type(age)==int and 1<=age<=120,'Enter an age from 1 to 120.')
        photo=d.get('photo');raw=None
        if photo:
            need(isinstance(photo,str) and photo.startswith('data:image/jpeg;base64,'),'That photo could not be read. Try another one.')
            try: raw=base64.b64decode(photo.split(',',1)[1],validate=True)
            except ValueError: raise RuleError('That photo could not be read. Try another one.')
            need(raw[:3]==b'\xff\xd8\xff' and len(raw)<=MAX_PHOTO,'That photo could not be read. Try another one.')
        with self.lock:
            s=self.s;need(s['phase']=='lobby','The show has started. Ask the host to add you in the next one.')
            need(host or s['signup_open'],'Sign-up is closed. Ask the host to open it.')
            i=self.player_by_id(d['id']) if d.get('id') else None
            need(not d.get('id') or i is not None,'That person is no longer on the list. Add them again.')
            need(all(p['name'].casefold()!=name.casefold() or n==i for n,p in enumerate(s['players'])),f'There is already a {name}. Add a last initial, like "{name} B".')
            need(i is not None or len(s['players'])<MAX_PLAYERS,f'The show is full ({MAX_PLAYERS} people).')
            fields=dict(name=name,family=family,age=age,group='adult' if age>=s['theme']['adult_age'] else 'young');old=''
            if raw:
                need(self.photos,'Photos are off because this show is not being saved.')
                self.photos.mkdir(mode=0o700,parents=True,exist_ok=True);file=secrets.token_hex(12)+'.jpg'
                (self.photos/file).write_bytes(raw);os.chmod(self.photos/file,0o600);fields['photo']=file
            if i is None:
                s['players'].append(self.person(fields));i=len(s['players'])-1
                if s['manual']:  # the host arranged the teams: leave them alone and find this person the best place
                    key=roster.family_key(fields);small=min(map(len,s['plan']))
                    min([t for t in s['plan'] if len(t)==small],key=lambda t:sum(roster.family_key(s['players'][p])==key for p in t)).append(i)
            else: old=s['players'][i]['photo'] if raw else '';s['players'][i].update(fields)
            if not s['manual']: self.arrange()
            self.commit();self.drop_photos([old]);return s['players'][i]
    def drop_photos(self,files):
        for f in files:
            if f and self.photos: (self.photos/Path(f).name).unlink(missing_ok=True)
    def remove(self,pid):
        s=self.s;need(s['phase']=='lobby','Remove people in the lobby.');i=self.player_by_id(pid);need(i is not None,'That person is no longer on the list.')
        s['players'].pop(i);s['plan']=[[p-(p>i) for p in t if p!=i] for t in s['plan']]
        if not s['manual']: self.arrange()
    def team_idx(self,v):
        need(type(v)==int and 0<=v<len(self.s['teams']),'Invalid team.'); return v
    # ---- Power cards: played before a question opens, for that question only ----
    def played(self,card):
        """{team: target} for this card on the current question."""
        return {i:c[card].get('target') for i,c in enumerate(self.s['cards']) if card in c and c[card]['key']==self.key()}
    def times(self,i):
        """What this team's winnings are multiplied by on the current question."""
        return 3 if i in self.played('triple') else 2 if i in self.played('double') else 1
    def play_card(self,i,card,target=None):
        s=self.s;m=self.q()['mode'];name=lambda t:s['teams'][t]['name']
        need(card in CARDS,'Unknown card.');need(s['phase']=='ready','Cards are played before a question opens.')
        need(m!='final','No power cards in the Final Gamble.');need(card not in s['cards'][i],'That card has already been used.')
        if card=='sabotage':
            need(m in ('buzz','audio'),'Sabotage only works in the buzzer rounds.')
            target=self.team_idx(target);need(target!=i,'Pick another team.');need(not self.played(card),'Someone has already played Sabotage on this question.')
        else:
            target=None;need(self.times(i)==1,'Only one points card per question.')
        s['cards'][i][card]=dict(key=self.key(),target=target)
        self.cue('card_'+card,f"{name(i)} freeze {name(target)}!" if card=='sabotage' else f"{name(i)} play {card.title()} Points!")
    def return_cards(self,i=None,card=None):
        for t,c in enumerate(self.s['cards']):
            for k in list(c):
                if c[k]['key']==self.key() and i in (None,t) and card in (None,k): del c[k]
    # ---- Bonus wheel: offered -> spinning -> landed (dares wait for the host) ----
    def wheel_offer(self,team):
        s=self.s;need(s['phase'] in ('intro','ready','revealed'),'Spin the wheel between questions.')
        need(not s.get('wheel') or s['wheel']['state']=='landed','The wheel is already in use.')
        need(not (s.get('wheel') or {}).get('open'),'Finish the last spin first.')
        team=roster.rng.randrange(len(s['teams'])) if team in (None,-1) else self.team_idx(team)
        s['wheel']=dict(team=team,state='offered',at=0,index=None,jitter=0,slices=roster.load_wheel(),text='',open=False,choices=[]);self.cue('wheel')
    def wheel_spin(self,team=None):
        w=self.s.get('wheel');need(w and w['state']=='offered','The wheel is not ready to spin.')
        need(team is None or team==w['team'],'It is not your spin.')
        w.update(state='spinning',at=time.time(),index=roster.rng.randrange(len(w['slices'])),jitter=.2+.6*roster.rng.random());self.cue('wheel_spin')
    def wheel_land(self):
        s=self.s;w=s['wheel'];x=w['slices'][w['index']];i=w['team'];w['state']='landed';good=True
        if x['type']=='points':
            self.add(i,x['points'],'Bonus wheel');good=x['points']>=0
            w['text']=f"{abs(x['points'])} points {'won' if good else 'lost'}!"
        elif x['type']=='steal':
            others=[t for t in range(len(s['teams'])) if t!=i];best=max(s['teams'][t]['score'] for t in others)
            victim=roster.rng.choice([t for t in others if s['teams'][t]['score']==best]);take=min(x['points'],max(0,best))
            if take: self.add(victim,-take,'Bonus wheel');self.add(i,take,'Bonus wheel')
            w['text']=f"{take} points stolen from {s['teams'][victim]['name']}!" if take else 'Nobody has any points to steal!'
        elif x['type']=='gift':
            if s['teams'][i]['score']>0: w.update(open=True,choices=[t for t in range(len(s['teams'])) if t!=i],text='Which team gets your gift?')
            else: w['text']='No points to give away. Lucky you!'
        elif x['type']=='card':
            w['choices']=self.returnable(i)
            if len(w['choices'])>1: w.update(open=True,text='Which card do you want back?')
            elif w['choices']: self.card_back(w['choices'][0])
            else: self.add(i,x['points'],'Bonus wheel');w['text']=f"No used card to give back, so {x['points']} points instead!"
        elif x['type']=='dare': w['open']=True;w['text']=x['detail'] or 'Do the dare!'
        else: w['text']='Go again!'
        self.cue('wheel_good' if good else 'wheel_bad',x['label'])
    def returnable(self,i):
        """Cards this team has used and could still play again later in the show."""
        s=self.s;first=s['i']+(s['phase']=='revealed')
        ahead={q['mode'] for r in range(s['r'],len(ROUNDS)) for q in ROUNDS[r]['questions'][first if r==s['r'] else 0:]}
        useful=dict(double=ahead-{'final'},triple=ahead-{'final'},sabotage=ahead&{'buzz','audio'});now=s['phase']=='ready'
        return [k for k in CARDS if k in s['cards'][i] and useful[k] and not (now and s['cards'][i][k]['key']==self.key())]
    def card_back(self,card):
        w=self.s['wheel'];del self.s['cards'][w['team']][card];w.update(open=False,text=('Sabotage' if card=='sabotage' else card.title()+' Points')+' is back in your hand!')
    def wheel_pick(self,choice,team=None):
        """The team's choice after landing on a gift or a card slice."""
        s=self.s;w=s.get('wheel');kind=w and w['index'] is not None and w['slices'][w['index']]['type']
        need(w and w['state']=='landed' and w['open'] and kind in ('gift','card'),'Nothing to choose.');need(team is None or team==w['team'],'It is not your spin.')
        need(type(choice) in (int,str) and choice in w['choices'],'Pick one of the choices.')
        if kind=='card': self.card_back(choice)
        else:
            give=min(w['slices'][w['index']]['points'],max(0,s['teams'][w['team']]['score']))
            self.add(w['team'],-give,'Bonus wheel gift');self.add(choice,give,'Bonus wheel gift');w.update(open=False,text=f"{give} points for {s['teams'][choice]['name']}. How generous!")
        self.cue('wheel_good')
    def wheel_dare(self,done):
        w=self.s.get('wheel');need(w and w['state']=='landed' and w['open'] and w['slices'][w['index']]['type']=='dare','No dare to judge.');w['open']=False
        x=w['slices'][w['index']]
        if done: self.add(w['team'],x['points'],'Bonus wheel dare')
        w['text']=f"Dare done! {x['points']} points!" if done else 'No points this time.';self.cue('wheel_good' if done else 'wheel_bad')
    def start_reveal(self,quick=False):
        """Reveal the planned teams one player at a time in a shuffled order, or all at once."""
        s=self.s;need(all(len(x)>=2 for x in s['plan']),'Every team needs at least two players. Add people or choose fewer teams.')
        order=[[p,t] for t,x in enumerate(s['plan']) for p in x];roster.rng.shuffle(order)
        for t in s['teams']: t['players']=[]
        s['draw']=dict(order=order,shown=0,auto=False,at=0);s['phase']='draw';self.cue('draw_start')
        if quick:
            for t,x in zip(s['teams'],s['plan']): t['players']=x[:]
            s['draw']['shown']=len(order);s['phase']='drawn';self.cue('teams')
    def draw_next(self):
        s=self.s;d=s['draw']
        need(s['phase']=='draw','The reveal is not running.')
        need(d['shown']<len(d['order']),'Everyone has been revealed.')
        need(time.time()-d['at']>=DRAW_GAP,'Let the last reveal land first.')
        p,t=d['order'][d['shown']];d['shown']+=1;d['at']=time.time();s['teams'][t]['players'].append(p)
        if d['shown']==len(d['order']): d['auto']=False
        self.cue('draw')
    def lineup(self):
        """The editable teams: the plan in the lobby, the real teams afterwards."""
        s=self.s;need(s['phase'] in ('lobby','drawn','intro','ready','revealed'),'Change players between questions.')
        return s['plan'] if s['phase']=='lobby' else [t['players'] for t in s['teams']]
    def player_idx(self,v):
        need(type(v)==int and 0<=v<len(self.s['players']),'Invalid player.');return v
    def lineup_changed(self,teams):
        s=self.s
        if s['phase']=='lobby': s['manual']=True
        if s['phase']!='lobby': need(all(teams),'A team cannot be left empty. Swap players instead.')
        for i,p in enumerate(s['players']): p['playing']=any(i in t for t in teams)
        if s['phase']!='lobby':
            for t,p in list(s['spot'].items()):
                if p not in teams[int(t)]:
                    del s['spot'][t]
                    if s['phase']=='ready':
                        s['spot_used'][str(p)]=max(0,s['spot_used'].get(str(p),0)-1);self.spot_for(int(t))
    def move(self,player,team):
        teams=self.lineup();player=self.player_idx(player)
        if team!=-1: team=self.team_idx(team)
        old=next((t for t in teams if player in t),None)
        if team!=-1 and old is teams[team]: return
        if old is not None: old.remove(player)
        if team!=-1: teams[team].append(player)
        self.lineup_changed(teams)
    def swap(self,a,b):
        teams=self.lineup();a=self.player_idx(a);b=self.player_idx(b);need(a!=b,'Pick two different players.')
        where={p:(t,t.index(p)) for t in teams for p in (a,b) if p in t}
        for old,new in ((a,b),(b,a)):
            if old in where: t,n=where[old];t[n]=new
        self.lineup_changed(teams)
    def spot_for(self,i):
        s=self.s;members=s['teams'][i]['players']
        if not members: return
        used=s['spot_used'];low=min(used.get(str(p),0) for p in members)
        p=roster.rng.choice([p for p in members if used.get(str(p),0)==low])
        s['spot'][str(i)]=p;used[str(p)]=used.get(str(p),0)+1
    def pick_spotlight(self):
        """One representative per team; nobody repeats until all teammates have had a turn."""
        s=self.s;s['spot']={}
        if self.q()['mode'] not in SPOTLIGHT: return
        for i in range(len(s['teams'])): self.spot_for(i)
    def q(self): return ROUNDS[self.s['r']]['questions'][self.s['i']]
    def key(self): return f"{self.s['epoch']}:{self.s['r']}:{self.s['i']}"
    def commit(self):
        self.s['rev']+=1
        if self.path:
            p=self.path.with_suffix('.tmp'); p.write_text(json.dumps(self.s,ensure_ascii=False),encoding='utf-8'); os.chmod(p,0o600); p.replace(self.path)
    def cue(self, kind, text='',sound=None):
        self.s['cue']={'id':self.s['cue']['id']+1,'type':kind,'text':text,'sound':sound}
    def clear_timer(self): self.s.update(deadline=0,paused=False,remaining=0)
    def timer(self,seconds): self.s.update(deadline=time.time()+seconds,paused=False,remaining=0)
    def count(self,delta,turn):
        """The host's tap counter for the team that is playing. It is saved as their result."""
        s=self.s;team=self.turn_team();need(self.q().get('count') and team is not None and s['phase'] in ('open','locked'),'Nothing to count right now.')
        need(turn==s['turn'],'That turn is over.');need(type(delta)==int and 0<abs(delta)<=20,'Invalid count.')
        s['judges'][str(team)]=max(0,s['judges'].get(str(team),0)+delta);self.cue('count')
    def turn_order(self):
        """Teams for a one-at-a-time challenge. A different team starts each question."""
        n=len(self.s['teams']);first=self.s['i']%n
        return [(first+k)%n for k in range(n)] if self.q().get('turns') else []
    def turn_team(self):
        order=self.turn_order();t=self.s.get('turn')
        return order[t] if order and t is not None else None
    def finish_input(self):
        s=self.s; p=s['phase'];q=self.q()
        if q.get('timed') and self.turn_team() is not None and p=='open':  # the clock is the score
            left=s['remaining'] if s['paused'] else max(0,s['deadline']-time.time())
            s['judges'][str(self.turn_team())]=int(min(q.get('max',q['seconds']),max(0,round(q['seconds']-left))))
        self.clear_timer()
        s['phase']={'secret':'secret_locked','wager':'wager_locked'}.get(p,'locked')
        self.cue('lock',"Time's up" if p!='wager' else 'Wagers locked')
    def prize(self):
        """What a correct buzz is worth now. Emoji clues lower it as they appear."""
        q=self.q();n=self.s.get('clues') or 0
        return q['prizes'][max(0,n-1)] if q.get('prizes') else q.get('points')
    def next_clue(self):
        s=self.s;q=self.q();e=q.get('emojis')
        if not e or s['phase']!='open' or s['paused'] or not s['deadline']: return False
        left=max(0,s['deadline']-time.time());due=max(1,min(len(e),len(e)+1-math.ceil(left*len(e)/q['seconds'])))
        if due<=(s.get('clues') or 0): return False  # clues never disappear, even if time is added
        s['clues']=due;self.cue('clue');return True
    def tick(self):
        with self.lock:
            if self.next_clue(): self.commit()
            if self.s['deadline'] and not self.s['paused'] and time.time()>=self.s['deadline']:
                self.finish_input(); self.commit()
            d=self.s['draw']
            if self.s['phase']=='draw' and d['auto'] and time.time()-d['at']>=DRAW_GAP+AUTO_EXTRA:
                self.draw_next(); self.commit()
            w=self.s.get('wheel')
            if w and w['state']=='spinning' and time.time()-w['at']>=SPIN_SECONDS: self.wheel_land(); self.commit()
    def team_for(self, token):
        return next((i for i,t in enumerate(self.s['teams']) if secrets.compare_digest(t['token'],token or '')),None)
    def join(self,code):
        code=code.strip().upper()
        with self.lock:
            t=next((t for t in self.s['teams'] if secrets.compare_digest(t['code'],code)),None)
            need(t is not None,'That code does not match a team. Check the TV.')
            t['joined']=True; self.commit(); return t['token']
    def reset_question(self,phase='ready'):
        self.clear_timer()
        self.s.update(phase=phase,buzz=None,excluded=[],sub={},secret={},wagers={},judges={},results=None,notice='',turn=None,clues=0)
        self.s['spot']={}
        if phase=='ready': self.pick_spotlight()
    def add(self,i,delta,reason):
        s=self.s; s['teams'][i]['score']+=delta
        s['history'].append({'team':i,'delta':delta,'reason':reason,'question':self.key()})
    def open(self):
        s=self.s;q=self.q();p=s['phase'];m=q['mode']
        need(p in ('ready','secret_locked','wager_locked'),'This question is not ready.')
        if p=='ready':
            if q.get('turns'): s['turn']=0
            s['excluded']=list(self.played('sabotage').values());s['clues']=1 if q.get('emojis') else 0
            s['phase']={'family':'secret','final':'wager'}.get(m,'open')
            sec=25 if m=='final' else q['seconds']
            self.timer(sec)
            self.cue('audio' if m=='audio' else 'open', 'Place your wagers' if m=='final' else 'Go!',q.get('sound') if m=='audio' else None)
        else:
            s['phase']='open'; self.timer(q['seconds']); self.cue('open','Go!')
    def submit(self,i,value):
        s=self.s;p=s['phase'];m=self.q()['mode'];k=str(i)
        need(not s['paused'],'Show is paused.')
        need(p in ('open','secret','wager'),'Submissions are closed.')
        if p=='wager':
            target=s['wagers']; value=intnum(value,max(0,s['teams'][i]['score']))
        elif p=='secret':
            target=s['secret']; value=txt(value)
        else:
            need(m in ('estimate','crowd','family','final','vote'),'This question uses a buzzer or a physical challenge.')
            if m=='family': need(k in s['secret'],'Your selected player missed the first submission.')
            target=s['sub']
            if m=='vote':
                value=intnum(value,len(s['players'])-1);need(s['players'][value]['playing'],'Vote for someone who is playing.')
            else: value=num(value) if m=='estimate' else txt(value)
        need(k not in target,'Your answer is already locked.')
        target[k]=value
        if len(target)==len(s['teams']): self.finish_input()
    def buzz(self,i):
        s=self.s;m=self.q()['mode']
        need(m in ('buzz','audio') and s['phase']=='open' and not s['paused'],'Buzzers are not open.')
        need(s['buzz'] is None and i not in s['excluded'],'Buzzer is locked.')
        s['buzz']=i;s['phase']='buzzed';self.timer(12); self.cue('buzz',s['teams'][i]['name'])
    def verdict(self,correct):
        s=self.s;q=self.q();i=s['buzz']
        need(q['mode'] in ('buzz','audio') and i is not None and s['phase'] in ('buzzed','locked'),'No active buzzer to judge.')
        reward=self.prize()*self.times(i) if correct else -q.get('penalty',50)
        self.add(i,reward,'Correct buzzer' if correct else 'Incorrect buzzer')
        if correct:
            s['results']={'deltas':{str(n):sum(h['delta'] for h in s['history'] if h['team']==n and h['question']==self.key() and h['reason'] in ('Correct buzzer','Incorrect buzzer')) for n in range(len(s['teams']))},'explanation':'Correct answer'}
            s['phase']='revealed';self.clear_timer();self.cue('correct','Correct!')
        else:
            s['excluded'].append(i);s['buzz']=None
            if len(s['excluded'])<len(s['teams']):
                s['phase']='open';self.timer(15);self.cue('wrong','Other teams may steal')
            else:
                s['phase']='locked';self.clear_timer();self.cue('wrong','No more steals')
    def judge(self,i,value):
        s=self.s;q=self.q();m=q['mode'];k=str(i)
        need(s['phase']=='locked','Lock submissions first.')
        if m=='physical':
            value=num(value,q.get('max',100000));order=self.turn_order()
            need(not order or i in order[:(s.get('turn') or 0)+1],'That team has not played yet.')
        elif m=='crowd':
            value=intnum(value, len(q['board']));need(k in s['sub'],'No answer submitted.')
        elif m in ('family','final'):
            need(type(value)==bool,'Choose correct or incorrect.')
            need(k in s['sub'],'No answer submitted.')
        else: raise RuleError('No manual grading needed.')
        s['judges'][k]=value
    def vote_winners(self):
        """Players with the most votes. At least two teams must agree."""
        votes=list(self.s['sub'].values());top=max(map(votes.count,votes),default=0)
        return sorted({v for v in votes if votes.count(v)==top}) if top>1 else []
    def compute(self):
        s=self.s;q=self.q();m=q['mode']; sub=s['sub'];j=s['judges']
        n=len(s['teams']);points=[0]*n
        if m=='estimate':
            points=rank_scores([abs(sub[str(i)]-q['number']) if str(i) in sub else None for i in range(n)])
        elif m=='vote':
            best=self.vote_winners()
            for k,v in sub.items(): points[int(k)]=q['points'] if v in best else 0
        elif m=='physical':
            need(len(j)==n,'Enter all measured results, including zero.')
            points=rank_scores([j[str(i)] for i in range(n)],True)
        elif m=='crowd':
            for k,v in sub.items():
                need(k in j,'Grade each submitted prediction.')
                points[int(k)]=q['board'][j[k]-1][1] if j[k] else 0
        elif m=='family':
            for k,v in sub.items():
                correct=j.get(k,match(v,[s['secret'].get(k,'')]))
                points[int(k)]=q['points'] if correct else 0
        elif m=='final':
            for i in range(n):
                k=str(i);w=s['wagers'].get(k,0)
                correct=k in sub and j.get(k,match(sub[k],[q['answer']]+q.get('aliases',[])))
                points[i]=w if correct else -w
        points=[p*self.times(i) if p>0 else p for i,p in enumerate(points)]
        for i,p in enumerate(points):
            if p:self.add(i,p,ROUNDS[s['r']]['name'])
        return points
    def reveal(self):
        s=self.s;q=self.q()
        need(s['phase']=='locked','Lock the question before revealing.')
        need(s['buzz'] is None,'Judge the active buzzer first.')
        need(not self.turn_order() or s.get('turn')==len(s['teams'])-1,'Every team needs its turn first.')
        pts=self.compute()
        if q['mode'] in ('buzz','audio'):
            pts=[sum(h['delta'] for h in s['history'] if h['team']==n and h['question']==self.key() and h['reason'] in ('Correct buzzer','Incorrect buzzer')) for n in range(len(s['teams']))]
        s['results']={'deltas':{str(i):p for i,p in enumerate(pts)}}
        self.clear_timer();s['phase']='revealed';self.cue('reveal','Results revealed')
    def advance(self):
        s=self.s;need(s['phase']=='revealed','Reveal the result before continuing.')
        if s['i']+1<len(ROUNDS[s['r']]['questions']):
            s['i']+=1;self.reset_question();self.cue('next')
        elif s['r']+1<len(ROUNDS):
            s['r']+=1;s['i']=0;self.reset_question('intro');self.cue('round')
        else:
            self.reset_question('finished');self.cue('winner','Championship results')
    def act(self,action,data,team=None):
        with self.lock:
            self.tick();before=copy.deepcopy(self.s)
            s=self.s
            try:
                if action not in ('reset','wipe','rename','announce','voice_status','pause','resume','adjust','replay','standings','draw_auto','stage'):
                    need(data.get('key')==self.key(),'Question changed. Try again.')
                w=s.get('wheel')
                if w and action in ('ready','open','next','skip','swap','move','respin'):
                    need(w['state']!='spinning','Let the wheel stop first.');need(not w['open'],'Finish the last spin first.');s['wheel']=None
                if team is not None:
                    need(action in ('buzz','submit','wheel_spin','wheel_pick','card'),'Not a team action.')
                    if action=='buzz': self.buzz(team)
                    elif action=='wheel_spin': self.wheel_spin(team)
                    elif action=='wheel_pick': self.wheel_pick(data.get('choice'),team)
                    elif action=='card': self.play_card(team,data.get('card'),data.get('target'))
                    else:self.submit(team,data.get('value'))
                elif action=='reset':
                    need(data.get('confirm')=='RESET','Reset confirmation required.')
                    for p in s['players']: p['playing']=True
                    self.s=self.fresh(s['players'],s['signup_open'])
                elif action=='wipe':
                    need(data.get('confirm')=='DELETE','Delete confirmation required.');self.s=self.fresh()
                elif action=='signup_open':
                    need(type(data.get('on'))==bool,'Choose open or closed.');s['signup_open']=data['on']
                elif action=='remove': self.remove(data.get('id'))
                elif action=='team_count':
                    n=data.get('count');need(s['phase']=='lobby','Change the number of teams in the lobby.')
                    need(type(n)==int and (n==0 or 2<=n<=len(s['theme']['teams'])),'Invalid number of teams.');s.update(teams_wanted=n,manual=False);self.arrange()
                elif action=='rename':
                    need(s['phase'] in ('lobby','draw','drawn'),'Names can be edited before the first round.')
                    s['teams'][self.team_idx(data.get('team'))]['name']=txt(data.get('name'))[:40]
                elif action=='begin':
                    need(s['phase']=='lobby','Already started.'); s['onstage']=False;self.start_reveal(data.get('quick') is True)
                elif action=='move':self.move(data.get('player'),data.get('team'))
                elif action=='shuffle':
                    need(s['phase']=='lobby','Teams can only be shuffled in the lobby.');s['manual']=False;self.arrange()
                elif action=='swap':self.swap(data.get('a'),data.get('b'))
                elif action=='stage':
                    need(self.cohost,'The co-host is switched off.');need(type(data.get('on'))==bool,'Choose on or off.')
                    if data['on'] and not s.get('onstage'): self.cue('entrance')
                    s['onstage']=data['on']
                elif action=='card': self.play_card(self.team_idx(data.get('team')),data.get('card'),data.get('target'))
                elif action=='card_undo':
                    need(s['phase']=='ready','The question has already opened.');self.return_cards(self.team_idx(data.get('team')),data.get('card'))
                elif action=='wheel': self.wheel_offer(data.get('team'))
                elif action=='wheel_spin': self.wheel_spin()
                elif action=='wheel_pick': self.wheel_pick(data.get('choice'))
                elif action=='wheel_dare':
                    need(type(data.get('done'))==bool,'Did they do it?');self.wheel_dare(data['done'])
                elif action=='wheel_close':
                    need(w and w['state']!='spinning','Let the wheel stop first.');s['wheel']=None
                elif action=='draw_next':self.draw_next()
                elif action=='draw_auto':
                    need(s['phase']=='draw','The reveal is not running.');s['draw']['auto']=not s['draw']['auto']
                elif action=='draw_finish':
                    need(s['phase']=='draw' and s['draw']['shown']==len(s['draw']['order']),'Reveal everyone first.')
                    s['phase']='drawn';self.cue('teams')
                elif action=='lobby':
                    need(s['phase'] in ('draw','drawn'),'The rounds have already begun.')
                    if s['phase']=='drawn': s['plan']=[t['players'][:] for t in s['teams']]
                    for t in s['teams']: t['players']=[]
                    s['draw'].update(order=[],shown=0,auto=False);s['phase']='lobby';self.cue('lobby')
                elif action=='start_rounds':
                    need(s['phase']=='drawn','Finish the team reveal first.');self.reset_question('intro');self.cue('round')
                elif action=='respin':
                    need(s['phase']=='ready' and s['spot'],'No spotlight players to change.')
                    for p in s['spot'].values(): s['spot_used'][str(p)]-=1
                    self.pick_spotlight();self.cue('spot')
                elif action=='ready':
                    need(s['phase']=='intro','Not a round intro.');self.reset_question()
                elif action=='open': s['onstage']=False;self.open()
                elif action=='lock':
                    need(s['phase'] in ('open','wager','secret','buzzed'),'Nothing to lock.');self.finish_input()
                elif action=='buzz':self.buzz(self.team_idx(data.get('team')))
                elif action=='submit':self.submit(self.team_idx(data.get('team')),data.get('value'))
                elif action=='verdict':
                    need(type(data.get('correct'))==bool,'Select correct or incorrect.');self.verdict(data['correct'])
                elif action=='judge':self.judge(self.team_idx(data.get('team')),data.get('value'))
                elif action=='next_turn':
                    order=self.turn_order();need(order and s['phase']=='locked' and s.get('turn') is not None,'Finish the current turn first.')
                    need(str(self.turn_team()) in s['judges'],'Save this team\'s result first.')
                    need(s['turn']+1<len(order),'Every team has played.')
                    s['turn']+=1;s['phase']='open';self.timer(self.q()['seconds']);self.cue('open','Go!')
                elif action=='count': self.count(data.get('delta'),data.get('turn'))
                elif action=='redo_turn':
                    need(self.turn_team() is not None and s['phase'] in ('open','locked'),'No turn to redo.')
                    s['judges'].pop(str(self.turn_team()),None);s['phase']='open';self.timer(self.q()['seconds']);self.cue('open','Go!')
                elif action=='reveal':self.reveal()
                elif action=='next':self.advance()
                elif action=='skip':
                    need(s['phase'] not in ('lobby','draw','drawn','finished','revealed','intro'),'Cannot skip here.');self.return_cards();self.clear_timer();s['buzz']=None;s['results']={'deltas':{},'explanation':'Skipped'};s['phase']='revealed';self.cue('reveal','Question skipped')
                elif action=='pause':
                    need(s['deadline'] and not s['paused'],'No running timer.')
                    s['remaining']=max(0,s['deadline']-time.time());s['deadline']=0;s['paused']=True
                elif action=='resume':
                    need(s['paused'],'Not paused.');self.timer(max(1,s['remaining']))
                elif action=='timer':
                    need(s['phase'] in ('open','buzzed','secret','wager'),'Question not active.');self.timer(intnum(data.get('seconds'),300) or 1)
                elif action=='adjust':
                    i=self.team_idx(data.get('team'));v=data.get('delta')
                    need(type(v)==int and -10000<=v<=10000,'Invalid points adjustment.');self.add(i,v,txt(data.get('reason','Host adjustment')))
                elif action=='replay':
                    need(self.q()['mode']=='audio' and s['phase'] in ('open','buzzed','locked'),'Not an active audio question.');self.cue('audio','Mystery sound',self.q()['sound'])
                elif action=='announce':
                    self.cue('announce',txt(data.get('text')))
                else: raise RuleError('Unknown action.')
                self.commit();kept={p['photo'] for p in self.s['players']};self.drop_photos([p['photo'] for p in before['players'] if p['photo'] not in kept])
            except Exception:
                self.s=before;raise
    def view(self,role='public',team=None):
        with self.lock:
            self.tick();s=self.s;q=self.q();r=ROUNDS[s['r']];p=s['phase'];m=q['mode'];host=role=='host';rev=p=='revealed'
            out={k:copy.deepcopy(s[k]) for k in ('rev','epoch','r','i','phase','deadline','remaining','paused','buzz','excluded','cue','notice')}
            out['onstage']=s['onstage'];x=s['theme']['rematch'];out['rematch']=copy.deepcopy(x) if x and x['team']<len(s['teams']) else None
            out.update({k:s['theme'][k] for k in ('title','tagline','host','colors')},cohost=self.cohost,signupOpen=s['signup_open'] and p=='lobby',photosOn=bool(self.photos))
            out['cards']=[{k:dict(now=v['key']==self.key(),target=v['target']) for k,v in c.items()} for c in s['cards']]
            w=s.get('wheel');out['wheel']=dict(copy.deepcopy(w),seconds=SPIN_SECONDS) if w else None
            out.update(key=self.key(),serverTime=time.time(),round=r['name'],intro=r['intro'],roundCount=len(ROUNDS),questionCount=len(r['questions']),mode=m,
                teams=[{k:t[k] for k in ('name','emoji','color','score','joined','players')} for t in s['teams']],
                players=[dict(name=x['name'],face=x['face'],photo=x['photo'][:12],playing=x['playing'],**({k:x[k] for k in ('id','age','family','group')} if host else {})) for x in s['players']],
                draw=dict(total=len(s['draw']['order']),shown=s['draw']['shown'],auto=s['draw']['auto'],
                          last=s['draw']['order'][s['draw']['shown']-1] if s['draw']['shown'] else None),
                spot=dict(s['spot']),
                submitted=list(map(int,s['sub'])),secretSubmitted=list(map(int,s['secret'])),wagerSubmitted=list(map(int,s['wagers'])))
            if host or p in ('open','buzzed','locked','revealed','secret','secret_locked'):
                out['prompt']=q['prompt'];out['detail']=q.get('detail','');out['unit']=q.get('unit','')
            if m=='final' and p in ('ready','wager','wager_locked') and not host:out.pop('prompt',None)
            order=self.turn_order()
            if order: out['turns']=dict(count=bool(q.get('count')),order=order,at=s.get('turn'),results=copy.deepcopy(s['judges']))
            out['category']=q.get('category');out['points']=self.prize()
            if q.get('emojis') and p in ('open','buzzed','locked','revealed'): out['emojis']=q['emojis'][:None if rev else s.get('clues') or 1];out['clueCount']=len(q['emojis'])
            if p=='drawn': out['codes']=[t['code'] for t in s['teams']]  # shown on the TV as QR codes
            if host:
                if p=='lobby': out.update(plan=copy.deepcopy(s['plan']),teamsWanted=s['teams_wanted'],teamsMost=len(s['theme']['teams']))
                out.update(question=copy.deepcopy(q),sub=copy.deepcopy(s['sub']),secret=copy.deepcopy(s['secret']),wagers=copy.deepcopy(s['wagers']),judges=copy.deepcopy(s['judges']),codes=[t['code'] for t in s['teams']],history=s['history'][-20:])
            if rev:
                out.update(answer=q.get('answer',q.get('number')),board=q.get('board'),results=s['results'],sub=s['sub'],secret=s['secret'],wagers=s['wagers'])
                if m=='physical':out['sub']=s['judges']
                if m=='vote':out['winners']=self.vote_winners()
            if team is not None:
                out['team']=team
                out['mySubmitted']=str(team) in s['sub'];out['mySecret']=str(team) in s['secret'];out['myWager']=str(team) in s['wagers']
            return out
