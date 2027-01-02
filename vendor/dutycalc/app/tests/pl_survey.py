import sys,glob,os,json;sys.path.insert(0,os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.plimport import import_packing_list
files=sorted(set(glob.glob('/workspace/customs/acd-*/*/*.xls*')+glob.glob('/workspace/customs/acd-*/*/*.et')))
files=[f for f in files if 'DUTY' not in f.upper()]
ok=0;rows=[]
for f in files:
    try:
        r=import_packing_list(f); c=r['chosen']
        rows.append((os.path.basename(f)[:58],c['name'][:12],c['n_items'],round(r['totals']['gw'],1),round(r['totals']['amount'],1),''.join(k[0] for k,v in c['has'].items() if v)))
        if c['n_items']: ok+=1
    except Exception as e:
        rows.append((os.path.basename(f)[:58],'ERR',str(e)[:60]))
for x in rows: print(*x,sep=' | ')
print('files',len(files),'with items',ok)
