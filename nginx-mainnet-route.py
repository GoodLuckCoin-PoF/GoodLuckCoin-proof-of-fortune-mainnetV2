#!/usr/bin/env python3
"""Add/remove one isolated route to the exact Mainnet HTTPS server. Fail closed."""
import os, re, sys, pathlib, stat, tempfile, subprocess, time, shutil
HOST=None
MARK='GLC_V2_MAINNET_COMPLETE'
RULE='''\n    # GLC_V2_MAINNET_COMPLETE BEGIN
    location = /v2-mainnet-complete { return 308 /v2-mainnet-complete/; }
    location ^~ /v2-mainnet-complete/ {
        proxy_pass http://127.0.0.1:3208/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_connect_timeout 3s;
        proxy_read_timeout 75s;
    }
    # GLC_V2_MAINNET_COMPLETE END
'''
TOKEN=re.compile(r'''#[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[{};]|[^\s{};#]+''')
def server_blocks(data):
    ts=[(m.group(),m.start(),m.end()) for m in TOKEN.finditer(data) if not m.group().startswith('#')]
    blocks=[]; stack=[]; words=[]
    for val,start,end in ts:
        if val=='{':
            key=words[0] if words else ''
            node={'key':key,'start':end,'end':None,'directives':[]}
            stack.append(node);words=[]
        elif val=='}':
            if not stack: raise ValueError('Unbalanced nginx braces')
            node=stack.pop()
            if words: raise ValueError('Unterminated nginx directive')
            node['end']=start
            if node['key']=='server': blocks.append(node)
            words=[]
        elif val==';':
            if stack and words: stack[-1]['directives'].append(words)
            words=[]
        else: words.append(val.strip('"\''))
    if stack: raise ValueError('Unbalanced nginx braces')
    return blocks
def candidate(data):
    found=[]
    for b in server_blocks(data):
        names=[w[1:] for w in b['directives'] if w[0]=='server_name']
        if not any(HOST in n for n in names):continue
        ssl=any(re.match(r'^(?:.*:)?443$',w[1]) and 'ssl' in w[2:] for w in b['directives'] if w[0]=='listen' and len(w)>1)
        if not ssl:continue
        if names!=[[HOST]]:raise ValueError('Mainnet HTTPS server has extra server_name; refusing edit')
        found.append(b)
    if len(found)>1:raise ValueError('Multiple HTTPS Mainnet blocks in one file')
    return found[0] if found else None
def edit(data,mode):
    b=candidate(data)
    if not b:raise ValueError('Exact HTTPS Mainnet block not found')
    body=data[b['start']:b['end']]
    if mode=='install':
        if RULE in body:return data
        if MARK in data or '/v2-mainnet-complete' in data:raise ValueError('Route collision; refusing edit')
        return data[:b['start']]+RULE+data[b['start']:]
    if mode=='remove':
        if RULE not in body:raise ValueError('Exact installed route not found; no edits')
        return data[:b['start']]+body.replace(RULE,'',1)+data[b['end']:]
    raise ValueError('Bad mode')
def replace_file(path,contents,original_stat):
    fd,tmp=tempfile.mkstemp(prefix='.glc-nginx-',dir=path.parent)
    try:
        os.fchmod(fd,stat.S_IMODE(original_stat.st_mode));os.fchown(fd,original_stat.st_uid,original_stat.st_gid)
        with os.fdopen(fd,'w') as f:f.write(contents);f.flush();os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
def run(mode):
    if mode not in ('install','remove'):raise ValueError('Use install or remove')
    p=subprocess.run(['nginx','-T'],capture_output=True,text=True,check=True)
    names=re.findall(r'^# configuration file (/.+):$',p.stdout,re.M)
    matches=[]
    for name in sorted(set(names)):
        path=pathlib.Path(name).resolve(strict=True)
        if not str(path).startswith('/etc/nginx/'):continue
        data=path.read_text()
        # Avoid parsing unrelated files (mime types, maps, etc.).
        if HOST not in data:continue
        if candidate(data):matches.append((path,data))
    if len(matches)!=1:raise ValueError('Expected exactly one dedicated HTTPS Mainnet server; no edits')
    path,data=matches[0];updated=edit(data,mode)
    if updated==data:print('MAINNET_ROUTE_ALREADY_PRESENT');return
    st=path.stat()
    if not stat.S_ISREG(st.st_mode):raise ValueError('Not a regular nginx config file')
    backup=pathlib.Path('/opt/glc/backups')
    backup.mkdir(mode=0o700,parents=True,exist_ok=True)
    fd,bak=tempfile.mkstemp(prefix='v2-mainnet-nginx-',suffix='.conf',dir=backup)
    with os.fdopen(fd,'w') as f:f.write(data)
    if path.read_text()!=data:raise ValueError('Configuration changed concurrently')
    replace_file(path,updated,st)
    try:
        subprocess.run(['nginx','-t'],check=True)
        subprocess.run(['systemctl','reload','nginx'],check=True)
    except Exception:
        replace_file(path,data,st)
        subprocess.run(['nginx','-t'],check=True)
        subprocess.run(['systemctl','reload','nginx'],check=True)
        raise
    print('MAINNET_ROUTE_'+mode.upper()+'_OK',path,'BACKUP',bak)
if __name__=='__main__':
    try:
        if len(sys.argv)!=3 or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{2,252}',sys.argv[2]) or 'testnet' in sys.argv[2].lower():raise ValueError('Require exact dedicated Mainnet HTTPS hostname')
        HOST=sys.argv[2];run(sys.argv[1])
    except Exception as e: print('NGINX_ROUTE_BLOCKED:',e,file=sys.stderr);sys.exit(1)
