# Usage: python3 -I build.py <design dir>   reads design.css and design.js there, writes mock.html there.
import sys,os,re,json
kit=os.path.dirname(os.path.abspath(__file__)); repo=next(p for p in [os.path.abspath(os.path.join(kit,*[".."]*n)) for n in range(1,6)] if os.path.exists(p+"/web/md.js")); d=sys.argv[1]
r=lambda p: open(p).read()
safe=lambda js: js.replace('</script','<\\/script')
mdjs=re.sub(r'^export ','',r(repo+'/web/md.js'),flags=re.M)
mdjs=re.sub(r'^import .*$','',mdjs,flags=re.M)
data='window.KIT={docs:%s,topics:%s};' % (r(kit+'/data.json'),r(kit+'/topics.json'))
data=data.replace('<','\\u003c')
html=('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>werk mockup</title><style>'
 +r(repo+'/web/style.css')+r(kit+'/kit.css')+r(d+'/design.css')+'</style></head><body>'+r(kit+'/body.html')
 +'<script>'+data+'</script><script>'+safe(mdjs)+'</script><script>'+safe(r(kit+'/kit.js'))+'</script><script>(()=>{'+safe(r(d+'/design.js'))+'})()</script></body></html>')
open(d+'/mock.html','w').write(html)
print('wrote',d+'/mock.html',len(html),'bytes')
