"""Windows-only CudaText acceptance; only this process's newly launched GUI thread is enumerated.
Uses workspace-local fixture directories, never global keyboard/clipboard or the Desktop server.
After npm run build: python native-acceptance.py geometry (source, unseeded control, seeded repeat).
"""
import _winapi
import ctypes as C
from ctypes import wintypes as W
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXE = Path.home()/'Programs/cudatext/cudatext.exe'
user32 = C.WinDLL('user32', use_last_error=True)
CB = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
def api(name, result, *args):
    f = getattr(user32, name); f.restype = result; f.argtypes = args; return f
thread_wins = api('EnumThreadWindows', W.BOOL, W.DWORD, CB, W.LPARAM)
children = api('EnumChildWindows', W.BOOL, W.HWND, CB, W.LPARAM)
owner = api('GetWindowThreadProcessId', W.DWORD, W.HWND, C.POINTER(W.DWORD))
visible = api('IsWindowVisible', W.BOOL, W.HWND)
class_name = api('GetClassNameW', C.c_int, W.HWND, W.LPWSTR, C.c_int)
caption = api('GetWindowTextW', C.c_int, W.HWND, W.LPWSTR, C.c_int)
post = api('PostMessageW', W.BOOL, W.HWND, W.UINT, W.WPARAM, W.LPARAM)
def enum(f, arg):
    found = []; cb = CB(lambda hwnd, _: (found.append(hwnd), 1)[1]); f(arg, cb, 0); return found
def label(f, h):
    buf = C.create_unicode_buffer(2048); f(h, buf, len(buf)); return buf.value

get_rect = api('GetWindowRect', W.BOOL, W.HWND, C.POINTER(W.RECT))
set_pos = api('SetWindowPos', W.BOOL, W.HWND, W.HWND, C.c_int, C.c_int, C.c_int, C.c_int, W.UINT)

def run(case, root=ROOT, *, move=False, pos=None):
    folder = Path(tempfile.mkdtemp(prefix=f'native-{case}-', dir=root)); settings = folder/'settings'; settings.mkdir()
    cwd = folder/'project'; cwd.mkdir(); draft = folder/'draft.txt'; seed = 'X' if case == 'cleared' else 'a中'; draft.write_bytes(('\ufeff'+seed).encode())
    (settings/'user.json').write_text(json.dumps(dict(ui_reopen_session=True, ui_reopen_session_cmdline=True, ui_auto_save_session=True, ui_session_save_interval=0, ui_backup_sessions=0, ui_history_disabled='U')))
    if pos is not None:
        (settings/'history.json').write_text(json.dumps({'pos': {'main': pos}}), encoding='utf-8')
    env = {k:v for k,v in os.environ.items() if k.lower() in 'systemroot windir comspec temp tmp userprofile homedrive homepath appdata localappdata programfiles path username lang'.split()}; env['PYTHONDONTWRITEBYTECODE']='1'
    args = [str(EXE), '-n', '-s='+str(settings), str(cwd), str(draft)]
    hp, ht, pid, tid = _winapi.CreateProcess(str(EXE),subprocess.list2cmdline(args),None,None,False,0,env,str(EXE.parent),subprocess.STARTUPINFO())
    print(f'case={case} pid={pid} fixture={folder}',flush=True)
    def alive(): return _winapi.WaitForSingleObject(hp,0) == 258
    def owned(h):
        p = W.DWORD(); return h and alive() and owner(h,C.byref(p)) == tid and p.value == pid
    def send(h, msg, w=0, l=0):
        if not owned(h) or h == 65535: raise RuntimeError('refusing to post to unowned handle')
        if not post(h,msg,w,l): raise C.WinError(C.get_last_error())
    def bounds(h):
        r = W.RECT()
        if not owned(h): raise RuntimeError('lost private window')
        if not get_rect(h, C.byref(r)): raise C.WinError(C.get_last_error())
        return (r.left, r.top, r.right-r.left, r.bottom-r.top)
    main = None
    try:
        deadline=time.monotonic()+12; known=[]
        while time.monotonic()<deadline and alive():
            wins=[h for h in enum(thread_wins,tid) if owned(h) and visible(h)]
            known=[(label(class_name,h),label(caption,h)) for h in wins]
            matched=[h for h in wins if label(class_name,h) in ('TfmMain','Window') and 'draft.txt' in label(caption,h)]
            if len(matched)==1: main=matched[0]; break
            time.sleep(.15)
        if not main: raise RuntimeError('no uniquely identified private draft main window; owned visible windows='+repr(known)+'; exit='+str(_winapi.GetExitCodeProcess(hp)))
        frame = bounds(main)
        if move:
            x, y, width, height = frame
            if not owned(main): raise RuntimeError('refusing to move unowned window')
            if not set_pos(main, None, x+31, y+23, max(420,width-73), max(310,height-61), 0x14):  # no Z change or activation
                raise C.WinError(C.get_last_error())
            frame = bounds(main)
            if frame == (x,y,width,height): raise RuntimeError('private source window did not move')
        print('observed frame (x,y,width,height):',frame,flush=True)
        if case!='clean':
            wins=[h for h in enum(children,main) if owned(h) and visible(h)]
            eds=[h for h in wins if label(class_name,h)=='TATSynEdit']
            if not eds:  # Some Windows builds name all widget classes 'Window'.
                class GUI(C.Structure):
                    _fields_ = [('size', W.DWORD), ('flags', W.DWORD)] + [(k, W.HWND) for k in ('active','focus','capture','menu','move','caret')] + [('rect', W.RECT)]
                info = GUI(); info.size = C.sizeof(info)
                if api('GetGUIThreadInfo', W.BOOL, W.DWORD, C.POINTER(GUI))(tid, C.byref(info)) and info.focus in wins:
                    eds = [info.focus]
            if len(eds)!=1: raise RuntimeError('cannot uniquely identify private editor: '+repr([label(class_name,h) for h in wins]))
            ed=eds[0]
            if case=='cleared': send(ed,0x100,0x2e,1); send(ed,0x101,0x2e,0xc0000001)
            else: send(ed,0x102,ord('Q'),1)
            time.sleep(.35)
        send(main,0x10); main=None
        if _winapi.WaitForSingleObject(hp,10000)!=0: raise RuntimeError('private window did not exit normally')
        if _winapi.GetExitCodeProcess(hp)!=0: raise RuntimeError('private editor exit='+str(_winapi.GetExitCodeProcess(hp)))
    finally:
        if main and owned(main): send(main,0x10); _winapi.WaitForSingleObject(hp,2500)
        if alive():
            print('test cleanup: terminate only held private process handle',flush=True); _winapi.TerminateProcess(hp,1); _winapi.WaitForSingleObject(hp,3000)
        _winapi.CloseHandle(ht); _winapi.CloseHandle(hp)
    snap=json.loads((settings/'default.cuda-session').read_text(encoding='utf-8-sig')); tab=snap.get('000',{})
    print('raw receipt:',json.dumps(dict(keys=list(snap), file=tab.get('file'), kind=tab.get('kind'), enc=tab.get('enc'), modified=tab.get('modified'), text=tab.get('text'), textPresent='text' in tab, ends=tab.get('ends')),ensure_ascii=True),flush=True)
    expected={'clean':seed,'dirty':'Q'+seed,'cleared':''}[case]
    if case == 'dirty' and (tab.get('modified') is not True or tab.get('text') != expected or draft.read_text(encoding='utf-8-sig') != seed):
        raise AssertionError('dirty receipt or unchanged draft file did not match')
    script="import {readCudaDraft} from './editor.js';import assert from 'node:assert/strict';const [s,d,want]=process.argv.slice(1);const actual=await readCudaDraft(s,d);console.log(JSON.stringify({actual}));assert.equal(actual,want)"
    subprocess.run(['node','--input-type=module','-e',script,str(settings),str(draft),expected],cwd=ROOT,check=True)

    return frame, settings

def geometry():
    with tempfile.TemporaryDirectory(prefix='native-geometry-', dir=ROOT) as root:
        target, settings = run('dirty',root,move=True)
        pos = json.loads((settings/'history.json').read_text(encoding='utf-8-sig'))['pos']['main']
        print('source native pos.main:',repr(pos),flush=True)
        control, _ = run('dirty',root)
        if control == target: raise AssertionError(f'empty settings unexpectedly restored {target}')
        restored, _ = run('dirty',root,pos=pos)
        if restored != target: raise AssertionError(f'seed restored {restored}, expected {target}')
        print(f'geometry PASS: no history={control}; seeded={restored}; unsaved draft verified',flush=True)

if __name__=='__main__':
    for case in sys.argv[1:] or ['clean','dirty','cleared']:
        if case == 'geometry': geometry()
        else: run(case)
