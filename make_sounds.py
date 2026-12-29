"""Create stand-alone original, non-musical mystery sound effects. No external recordings."""
import wave, math, random, array
from pathlib import Path
D=Path(__file__).parent/'static'
SR=22050
rng=random.Random(29)
def build(name, duration, hits):
    a=[0.0]*int(SR*duration)
    for t,d,f,amp,decay,noise in hits:
        for j in range(min(int(d*SR),len(a)-int(t*SR))):
            u=j/SR
            tone=sum(math.sin(2*math.pi*f*k*u)*w for k,w in [(1,.75),(1.83,.2),(2.68,.05)])
            a[int(t*SR)+j]+=amp*math.exp(-decay*u)*((1-noise)*tone+noise*rng.uniform(-1,1))
    out=array.array('h',(max(-32767,min(32767,int(x*29000))) for x in a))
    with wave.open(str(D/name),'wb') as fw: fw.setparams((1,2,SR,len(out),'NONE','not compressed')); fw.writeframes(out.tobytes())
build('sound-1.wav',3.5,[(t,.27,180,.85,15,.22) for t in [.25,.58,.92,2.15,2.48,2.81]])
hits=[]; t=.2; step=.6
while t<3 and step>.055:
    hits.append((t,.09,1200,.65,58,.35)); t+=step; step*=.75
build('sound-2.wav',3.3,hits)
build('sound-3.wav',3.7,[(.13+i*.16+rng.uniform(0,.06),.045,rng.uniform(700,1800),rng.uniform(.3,.7),100,.8) for i in range(20) if i not in (5,12,13)])
build('sound-4.wav',4.4,[(.15+i*.5,.06,1500 if i%2 else 950,.5,70,.65) for i in range(9)])

# Rematch set. Each function gives the sample value at time t (seconds).
def save(name,duration,f):
    a=[f(i/SR) for i in range(int(SR*duration))];top=max(map(abs,a))
    out=array.array('h',(int(x/top*24000) for x in a))
    with wave.open(str(D/name),'wb') as fw: fw.setparams((1,2,SR,len(out),'NONE','not compressed')); fw.writeframes(out.tobytes())
sine=lambda f,t:math.sin(2*math.pi*f*t)
edge=lambda u,d,r=.006:max(0,min(1,u/r,(d-u)/r))  # soft start and end, so nothing clicks
def reversing(t):
    u=t%1.0;return edge(u,.5)*(sine(1150,t)+.35*sine(2300,t)+.15*sine(3450,t))
def crickets(t):
    x=0
    for f,gap,off,amp in ((4300,.62,0,1),(4750,.81,.3,.55)):
        u=(t+off)%gap;k=u%.034
        if u<.17:x+=amp*edge(k,.022)*sine(f,t)
    return x
def telephone(t):
    u=t%3.0
    if u>2.0:return 0
    k=u%.05;return math.exp(-k*22)*edge(u,2.0,.01)*(sine(1480,t)+.8*sine(1870,t)+.35*sine(3950,t))
def heartbeat(t):
    x=0
    for start,f,amp in ((.05,105,1),(.36,135,.75)):
        u=t%.95-start
        if u>0:x+=amp*math.exp(-u*17)*min(1,u/.008)*(sine(f,u)+.8*sine(2*f,u)+.4*sine(3*f,u))
    return x
save('sound-5.wav',4.5,reversing);save('sound-6.wav',4.5,crickets);save('sound-7.wav',5.0,telephone);save('sound-8.wav',5.6,heartbeat)
