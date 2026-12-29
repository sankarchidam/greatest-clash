"""Loads a theme pack and deals players into balanced teams. Standard library only."""
import json, random, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent
THEMES=ROOT/'themes'
DIR=THEMES/'starter'   # the theme in use; see use()
HOST=''                # overrides the host name in theme.json
CODE_CHARS='ABCDEFGHJKMNPQRSTUVWXYZ23456789'
MODES=('buzz','audio','crowd','estimate','physical','vote','family','final')
rng=random.SystemRandom()

class ConfigError(ValueError): pass

# ---- Reading theme files ----
def use(name,host=''):
    """Choose the theme folder. Every loader below reads from it."""
    global DIR,HOST
    folder=THEMES/Path(str(name)).name
    if not (folder/'theme.json').is_file(): raise ConfigError(f'There is no theme called "{name}". Available: {", ".join(themes())}.')
    DIR=folder;HOST=str(host or '').strip()[:40]
def themes(): return sorted(f.parent.name for f in THEMES.glob('*/theme.json'))

def read_json(path):
    """Strict JSON, except that a stray comma before ] or } is forgiven."""
    try: text=path.read_text(encoding='utf-8')
    except FileNotFoundError: raise ConfigError(f'{path.name} is missing from the {path.parent.name} theme.')
    try: return json.loads(text)
    except json.JSONDecodeError: pass
    try: return json.loads(re.sub(r'("(?:\\.|[^"\\])*")|,(?=\s*[\]}])',lambda m:m[1] or '',text))
    except json.JSONDecodeError as e: raise ConfigError(f'{path.name} has a typo on line {e.lineno}: {e.msg}')

def names():
    raw=read_json(DIR/'theme.json')
    return dict(title=str(raw.get('title') or 'Family Clash').strip()[:60],host=HOST or str(raw.get('host') or 'the host').strip()[:40])
def fill(value,words=None):
    """Replace {host} and {title} in every string of a theme file."""
    words=words or names()
    if isinstance(value,str):
        for k,v in words.items():
            value=re.sub(r'(^|[.!?]\s+)\{'+k+r'\}',lambda m:m[1]+v[:1].upper()+v[1:],value).replace('{'+k+'}',v)
        return value
    if isinstance(value,list): return [fill(v,words) for v in value]
    if isinstance(value,dict): return {k:fill(v,words) for k,v in value.items()}
    return value

def load_theme():
    return parse_theme(read_json(DIR/'theme.json'))
def parse_theme(raw):
    def check(ok,msg):
        if not ok: raise ConfigError('theme.json: '+msg)
    check(isinstance(raw,dict),'must be an object.')
    host=HOST or str(raw.get('host') or 'the host').strip()[:40]
    teams=[]
    check(isinstance(raw.get('teams'),list) and 2<=len(raw['teams'])<=6,'list between 2 and 6 teams.')
    for t in raw['teams']:
        check(isinstance(t,dict),'every team must be an object.')
        name=str(t.get('name','')).strip()[:40]; check(name,'every team needs a name.')
        color=str(t.get('color','#64A8FF')); check(re.fullmatch(r'#[0-9a-fA-F]{6}',color),f'{name} needs a color like #64A8FF.')
        teams.append(dict(name=name,emoji=str(t.get('emoji',''))[:8],color=color))
    lower=[t['name'].lower() for t in teams]; check(len(set(lower))==len(lower),'two teams have the same name.')
    colors=raw.get('colors') or {}; check(isinstance(colors,dict),'colors must be an object.')
    for k,v in colors.items(): check(k in ('accent','background') and re.fullmatch(r'#[0-9a-fA-F]{6}',str(v)),'colors may hold accent and background, like #F1D185.')
    age=raw.get('adult_age',18); check(type(age)==int and 1<=age<=99,'adult_age must be a whole number.')
    out=dict(title=str(raw.get('title') or 'Family Clash').strip()[:60],tagline=str(raw.get('tagline') or '').strip()[:160],
        host=host,place=str(raw.get('place') or '').strip()[:80],adult_age=age,colors=colors,teams=teams,rematch=None)
    x=raw.get('rematch') or {}; check(isinstance(x,dict),'rematch must be an object.')
    if x.get('champions'):
        for k in ('champions','runner_up'): check(not x.get(k) or str(x[k]).lower() in lower,f'rematch.{k} must be one of the team names.')
        check(type(x.get('score',0))==int,'rematch.score must be a whole number.')
        out['rematch']=dict(team=lower.index(str(x['champions']).lower()),score=x.get('score',0),runner_up=lower.index(str(x['runner_up']).lower()) if x.get('runner_up') else None)
    return out

def load_questions():
    return parse_questions(fill(read_json(DIR/'questions.json')))
def parse_questions(rounds):
    """Check the question bank up front, so a mistake never surfaces in the middle of a show."""
    whole=lambda v,low=1:type(v)==int and v>=low
    text=lambda v:isinstance(v,str) and bool(v.strip())
    if not isinstance(rounds,list) or not rounds: raise ConfigError('questions.json: list at least one round.')
    for r in rounds:
        name=r.get('name') if isinstance(r,dict) else None
        if not text(name) or not text(r.get('intro')) or not isinstance(r.get('questions'),list) or not r['questions']:
            raise ConfigError(f'questions.json: round "{name}" needs a name, an intro and at least one question.')
        for n,q in enumerate(r['questions'],1):
            def check(ok,msg):
                if not ok: raise ConfigError(f'questions.json: {name}, question {n}: {msg}')
            check(isinstance(q,dict),'must be an object.');m=q.get('mode')
            check(m in MODES,'mode must be one of '+', '.join(MODES)+'.')
            check(text(q.get('prompt')),'needs a prompt.');check(whole(q.get('seconds')) and q['seconds']<=600,'seconds must be a whole number from 1 to 600.')
            if m in ('buzz','audio'):
                check(text(q.get('answer')),'needs an answer.');check(whole(q.get('points')),'needs points.');check(whole(q.get('penalty',50),0),'penalty must be a whole number.')
                if 'emojis' in q or 'prizes' in q:
                    e,p=q.get('emojis'),q.get('prizes');check(isinstance(e,list) and isinstance(p,list) and e and len(e)==len(p) and all(map(text,e)) and all(map(whole,p)),'emojis and prizes must be lists of the same length.')
            if m=='audio': check(re.fullmatch(r'sound-[1-8]\.wav',str(q.get('sound'))),'sound must be sound-1.wav to sound-8.wav.')
            if m in ('vote','family'): check(whole(q.get('points')),'needs points.')
            if m=='crowd':
                b=q.get('board');check(isinstance(b,list) and b and all(isinstance(x,list) and len(x)==2 and text(x[0]) and whole(x[1]) for x in b),'board must be a list like [["Pizza", 300], ["Pasta", 200]].')
            if m=='estimate': check(type(q.get('number')) in (int,float) and q['number']>=0,'needs a number that is not negative.')
            if m=='physical':
                check(text(q.get('unit')),'needs a unit.');check(not (q.get('timed') or q.get('count') or q.get('lists')) or q.get('turns'),'timed, count and lists need "turns": true.')
                check(not (q.get('timed') and q.get('count')),'use timed or count, not both.')
                check(isinstance(q.get('lists',[]),list) and all(isinstance(x,list) and x and all(map(text,x)) for x in q.get('lists',[])),'lists must be lists of prompts.')
            if m=='final':
                check(text(q.get('category')) and text(q.get('answer')),'needs a category and an answer.')
                check(isinstance(q.get('aliases',[]),list) and all(map(text,q.get('aliases',[]))),'aliases must be a list of answers.')
    return rounds

def wheel_rules():
    """One sentence per slice, straight from wheel.json, so the rules always describe the real wheel."""
    try: slices=load_wheel()
    except ConfigError: return []
    say=dict(points=lambda x:f"the team {'wins' if x['points']>=0 else 'loses'} {abs(x['points'])} points.",
        steal=lambda x:f"takes up to {x['points']} points from the highest-scoring other team.",
        gift=lambda x:f"the team chooses another team on its phone and gives it up to {x['points']} of its own points. With no points to give, nothing happens.",
        card=lambda x:f"the team gets back one power card it has already used, and chooses which on its phone if there is more than one. If there is none it could still use, it wins {x['points']} points instead.",
        dare=lambda x:f"a team dare worth {x['points']} points. {x['detail']}",again=lambda x:'the team gets another spin.')
    return list(dict.fromkeys(f"Slice {x['label']}: {say[x['type']](x)}" for x in slices))

def load_rules():
    """Read fresh each time, so edits to rules.json apply immediately."""
    raw=fill(read_json(DIR/'rules.json'))
    lines=lambda v:isinstance(v,list) and all(isinstance(x,str) for x in v)
    if not (isinstance(raw,dict) and lines(raw.get('show')) and lines(raw.get('cards',[])) and lines(raw.get('wheel',[])) and isinstance(raw.get('rounds'),dict) and all(map(lines,raw['rounds'].values()))):
        raise ConfigError('rules.json needs "show" and "rounds", each holding lists of sentences.')
    return dict(show=raw['show'],cards=raw.get('cards',[]),wheel=raw.get('wheel',[])+wheel_rules(),rounds=raw['rounds'])

def load_wheel():
    raw=fill(read_json(DIR/'wheel.json'))
    out=[]
    for x in (raw.get('slices') if isinstance(raw,dict) else None) or []:
        label=str(x.get('label','')).strip()[:18];kind=x.get('type');points=x.get('points',0)
        if not label or kind not in ('points','steal','dare','again','gift','card') or type(points)!=int or abs(points)>5000 or (points<0 and kind!='points'):
            raise ConfigError(f'wheel.json: check the slice "{label}".')
        out.append(dict(label=label,type=kind,points=points,detail=str(x.get('detail',''))[:160]))
    if not 4<=len(out)<=12: raise ConfigError('wheel.json needs 4 to 12 slices.')
    return out

def load_roast():
    f=DIR/'roast.txt'
    return fill(f.read_text(encoding='utf-8').strip())[:6000] if f.is_file() else ''

def cohost_file(key):
    """Optional pictures of Jessica, named in theme.json: cohost_photo and cohost_full_body."""
    try: name=read_json(DIR/'theme.json').get(key)
    except ConfigError: name=None
    f=DIR/Path(str(name)).name if name else None
    return f if f and f.is_file() else None

def check_theme():
    """Load everything once. Returns gentle warnings; raises ConfigError for real mistakes."""
    theme=load_theme();rounds=load_questions();rules=load_rules();load_wheel();notes=[]
    for r in rounds:
        if r['name'] not in rules['rounds']: notes.append(f'rules.json has no rules for "{r["name"]}".')
        for q in r['questions']:
            if q.get('lists') and len(q['lists'])<len(theme['teams']): notes.append(f'"{q["prompt"]}" has {len(q["lists"])} lists, but the theme allows {len(theme["teams"])} teams.')
    for name in rules['rounds']:
        if name not in [r['name'] for r in rounds]: notes.append(f'rules.json describes "{name}", which is not a round in questions.json.')
    return notes

# ---- Teams ----
def new_code(): return ''.join(rng.choice(CODE_CHARS) for _ in range(5))
def family_key(p): return re.sub(r'\s+',' ',str(p.get('family') or '')).strip().casefold()
def suggested_teams(players,most):
    """About three or four people per team, and never more than four teams unless the host asks."""
    n=sum(p['playing'] for p in players);return max(2,min(4,most,(2*n+3)//7))

CLOSE_ENOUGH=3  # average ages within this many years count as equal, which leaves room for luck
def random_plan(players,n):
    """Deal everyone who is playing into n random teams, in this order of importance:
    1. Team sizes, adults and kids each differ by at most one between teams (always true).
    2. As few people as possible share a team with their own family.
    3. Average ages are as close as possible."""
    age=[p.get('age') or 0 for p in players];family=[family_key(p) for p in players]
    adults=[i for i,p in enumerate(players) if p['playing'] and p['group']=='adult'];kids=[i for i,p in enumerate(players) if p['playing'] and p['group']!='adult']
    def pairs(team):
        names=[family[i] for i in team if family[i]];return sum(c*(c-1)//2 for c in map(names.count,set(names)))
    def deal():
        seats=list(range(n));rng.shuffle(seats);rng.shuffle(adults);rng.shuffle(kids);plan=[[] for _ in seats]
        for k,i in enumerate(adults+kids): plan[seats[k%n]].append(i)  # kids carry on where the adults stopped
        return plan
    def spread(means): m=[x for x in means if x is not None];return max(CLOSE_ENOUGH,max(m)-min(m)) if m else 0
    def improve(plan):
        """Swap like for like (adult with adult, kid with kid) until no swap helps, so rule 1 always holds."""
        clash=[pairs(t) for t in plan];mean=[sum(age[i] for i in t)/len(t) if t else None for t in plan];cost=(sum(clash),spread(mean));better=True
        while better:
            better=False
            for group in (adults,kids):
                for x,a in enumerate(group):
                    for b in group[x+1:]:
                        ta=next(k for k,t in enumerate(plan) if a in t);tb=next(k for k,t in enumerate(plan) if b in t)
                        if ta==tb or (family[a]==family[b] and age[a]==age[b]): continue
                        A=[b if i==a else i for i in plan[ta]];B=[a if i==b else i for i in plan[tb]]
                        c2=clash[:];m2=mean[:];c2[ta],c2[tb]=pairs(A),pairs(B);m2[ta]=sum(age[i] for i in A)/len(A);m2[tb]=sum(age[i] for i in B)/len(B)
                        new=(sum(c2),spread(m2))
                        if new<cost: plan[ta],plan[tb],clash,mean,cost,better=A,B,c2,m2,new,True
        return cost,plan
    tries=[improve(deal()) for _ in range(12 if len(adults)+len(kids)<=30 else 4)]
    best=min(c for c,_ in tries)
    return rng.choice([p for c,p in tries if c==best])
