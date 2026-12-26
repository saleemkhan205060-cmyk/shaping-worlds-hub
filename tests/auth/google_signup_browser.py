"""Controlled Google chooser regression; no Google credentials or real writes.
Copy to its own /tmp/browser folder and run against the existing dev server.
"""
import asyncio, base64, json
from pathlib import Path
from playwright.async_api import async_playwright, expect

BASE = 'http://localhost:8080'
TOKEN = 'header.' + base64.urlsafe_b64encode(json.dumps({'email':'chosen@example.com', 'name':'Google Name'}).encode()).decode().rstrip('=') + '.signature'
GSI = '''window.google = {accounts: {id: {
 initialize: config => {window.testGoogleConfig = config;},
 renderButton: (parent) => {const b=document.createElement('button'); b.type='button'; b.textContent='Continue with Google'; b.dataset.testid='google-chooser-test'; b.style.cssText='width:100%;height:42px'; b.onclick=()=>window.testGoogleConfig.callback({credential:window.testGoogleToken}); parent.appendChild(b);},
 cancel:()=>{}
}}};'''

async def main():
 async with async_playwright() as pw:
  browser = await pw.chromium.launch(headless=True)
  for native in (False, True):
   context = await browser.new_context(viewport={'width':1280,'height':1800})
   await context.add_init_script('window.testGoogleToken='+json.dumps(TOKEN)+';'+GSI)
   page = await context.new_page()
   writes, errors = [], []
   page.on('pageerror', lambda error: errors.append(str(error)))
   async def guard(route):
    request = route.request
    if '/api/public/legal' in request.url:
     await route.fulfill(status=200, content_type='application/json', body=json.dumps({'terms':'Complete Terms.\n\nFinal Terms paragraph.'}))
    elif '/auth/v1/' in request.url and request.method == 'POST':
     writes.append((request.url, json.loads(request.post_data or '{}')))
     if '/signup' in request.url:
      await route.fulfill(status=200, content_type='application/json', body=json.dumps({'user':{'id':'00000000-0000-4000-8000-000000000099','email':'chosen@example.com'},'session':None}))
     else:
      await route.fulfill(status=400, content_type='application/json', body=json.dumps({'error':'invalid_grant','error_description':'Controlled test: no real Google token'}))
    elif request.method not in ('GET','HEAD','OPTIONS') and ('/rest/v1/' in request.url or '/storage/v1/' in request.url):
     await route.abort()
    else:
     await route.continue_()
   await context.route('**/*', guard)
   try:
    await page.goto(BASE+'/auth', wait_until='domcontentloaded')
    await expect(page.get_by_test_id('google-chooser-test')).to_be_visible()
    await page.get_by_role('button', name='Create an account', exact=True).click()
    await expect(page.get_by_role('heading',name='Create your account',exact=True)).to_be_visible()
    await expect(page.get_by_test_id('google-chooser-test')).to_be_visible()
    if native:
     await page.evaluate('''() => {
       window.androidBridge = {};
       window.Capacitor.isNativePlatform=()=>true;
       window.Capacitor.getPlatform=()=> 'android';
       window.Capacitor.PluginHeaders=[{name:'SocialLogin', methods:[{name:'initialize',rtype:'promise'},{name:'login',rtype:'promise'}]}];
       window.testNativeCalls=[];
       window.Capacitor.nativePromise=async (plugin,method,options)=> {
         window.testNativeCalls.push({plugin,method,options});
         if(method==='login') return {result:{responseType:'online',idToken:window.testGoogleToken}};
         return {};
       };
     }''')
     # Trigger a re-render so only the native visible Google button remains.
     await page.get_by_placeholder('Email',exact=True).fill('old@example.com')
     await expect(page.get_by_test_id('google-chooser-test')).to_have_count(0)
     await page.get_by_role('button',name='Continue with Google',exact=True).click()
    else:
     await page.get_by_test_id('google-chooser-test').click()
    await expect(page.get_by_placeholder('Email',exact=True)).to_have_value('chosen@example.com')
    for field in ('Full Name','Age','Gender'):
     await expect(page.get_by_label(field,exact=True)).to_have_value('')
    await expect(page.get_by_placeholder('Password (min 6 chars)',exact=True)).to_have_value('')
    await expect(page.get_by_role('button',name='Select Country',exact=True)).to_be_visible()
    await page.get_by_role('button',name='Next',exact=True).click()
    await expect(page.get_by_role('heading',name='Terms & Conditions',exact=True)).to_have_count(0)
    assert not writes, 'Selecting Google must not create an account or session'
    await page.get_by_label('Full Name',exact=True).fill('Manual Name')
    await page.get_by_label('Age',exact=True).select_option('30')
    await page.get_by_label('Gender',exact=True).select_option('Female')
    await page.get_by_role('button',name='Select Country',exact=True).click()
    dialog=page.get_by_role('dialog')
    await dialog.get_by_role('combobox').fill('Pakistan')
    await dialog.get_by_role('option',name='Pakistan',exact=True).click()
    await page.get_by_placeholder('Password (min 6 chars)',exact=True).fill('Manual-password-42')
    await page.get_by_role('button',name='Next',exact=True).click()
    await expect(page.get_by_test_id('signup-terms-text')).to_be_visible()
    create=page.get_by_role('button',name='Create account',exact=True)
    await expect(create).to_be_disabled()
    assert not writes
    await page.get_by_role('button',name='Back to Sign Up',exact=True).click()
    await expect(page.get_by_placeholder('Email',exact=True)).to_have_value('chosen@example.com')
    await expect(page.get_by_label('Full Name',exact=True)).to_have_value('Manual Name')
    await expect(page.get_by_label('Age',exact=True)).to_have_value('30')
    await expect(page.get_by_label('Gender',exact=True)).to_have_value('Female')
    await expect(page.get_by_role('button',name='Pakistan',exact=True)).to_be_visible()
    await expect(page.get_by_placeholder('Password (min 6 chars)',exact=True)).to_have_value('Manual-password-42')
    if not native:
     await expect(page.get_by_test_id('google-chooser-test')).to_be_visible()
     await page.get_by_test_id('google-chooser-test').click()
     await expect(page.get_by_label('Full Name',exact=True)).to_have_value('Manual Name')
    await page.get_by_role('button',name='Next',exact=True).click()
    await expect(create).to_be_disabled()
    await page.get_by_role('checkbox',name='I have read and agree to the complete Terms & Conditions.',exact=True).check()
    await create.click()
    await expect(page.get_by_text('Account created! Check your email to confirm.',exact=True)).to_be_visible()
    assert len(writes)==1 and '/signup' in writes[0][0]
    data=writes[0][1]
    assert data['email']=='chosen@example.com' and data['password']=='Manual-password-42'
    assert data['data']=={'display_name':'Manual Name','age':30,'gender':'Female','country':'Pakistan'}
    assert not errors, errors
    print('PASS', 'native simulation' if native else 'web', ': only Email filled; no auth exchange; manual fields required; Terms/Back preserved; one accepted signup (intercepted)')
    await page.screenshot(path=str(Path(__file__).parent / ('native.png' if native else 'web.png')))
   except Exception:
    print(await page.locator('body').aria_snapshot())
    raise
   await context.close()
  # Sign In still exchanges the Google credential; return a controlled error,
  # not a real session, to avoid creating/signing in any account.
  context=await browser.new_context(viewport={'width':1280,'height':1800})
  await context.add_init_script('window.testGoogleToken='+json.dumps(TOKEN)+';'+GSI)
  page=await context.new_page()
  requests=[]
  async def signin_guard(route):
   if '/auth/v1/token' in route.request.url:
    requests.append(json.loads(route.request.post_data))
    await route.fulfill(status=400,content_type='application/json',body='{"error":"invalid_grant","error_description":"Controlled test failure"}')
   elif route.request.method not in ('GET','HEAD','OPTIONS'):
    await route.abort()
   else:
    await route.continue_()
  await context.route('**/*',signin_guard)
  try:
   await page.goto(BASE+'/auth',wait_until='domcontentloaded')
   await expect(page.get_by_test_id('google-chooser-test')).to_be_visible()
   await page.get_by_role('button',name='Create an account',exact=True).click()
   await expect(page.get_by_role('heading',name='Create your account',exact=True)).to_be_visible()
   await page.get_by_role('button',name='Sign in',exact=True).click()
   await expect(page.get_by_test_id('google-chooser-test')).to_be_visible()
   async with page.expect_response(lambda response: '/auth/v1/token' in response.url):
    await page.get_by_test_id('google-chooser-test').click()
   assert len(requests)==1 and requests[0]['provider']=='google' and requests[0]['id_token']==TOKEN
   await expect(page.get_by_placeholder('Email',exact=True)).to_have_value('')
   print('PASS Sign In: returning from Sign Up restores normal Google token exchange; no real authentication')
  except Exception:
   print(await page.locator('body').aria_snapshot())
   raise
  await browser.close()

asyncio.run(main())
