// Only the Firebase client receives credentials. Game requests carry a
// short-lived ID token and never a password, refresh token or editable ID.
const keystoneAccount=(()=>{
  const el=id=>document.getElementById(id)
  const email=el('accountEmail'),password=el('accountPassword'),form=el('emailForm')
  const submit=el('accountSubmit'),feedback=el('profileFeedback'),intro=el('accountIntro')
  const buttons=el('playerWelcome').querySelectorAll('button,input')
  const resend=el('resendEmail')
  let sdk,auth,mode,busy=false,connected=false,offline='',retryAt=0
  const say=message=>{feedback.textContent=message}
  function explain(error){
    const code=error?.code
    if(code==='auth/too-many-requests')return 'Too many attempts. Wait a few minutes before trying again.'
    if(code==='auth/invalid-email')return 'Enter a valid email address.'
    if(code==='auth/weak-password'||code==='auth/password-does-not-meet-requirements')return 'Use a stronger password with at least 8 characters.'
    if(code==='auth/email-already-in-use')return 'Unable to register this email. Try logging in or resetting your password.'
    if(code==='auth/network-request-failed')return 'Check your connection and try again.'
    if(['auth/user-not-found','auth/wrong-password','auth/invalid-credential','auth/user-disabled'].includes(code))return 'Could not log in. Check your email and password or reset your password.'
    if(code==='auth/operation-not-allowed'||code==='auth/invalid-api-key')return 'Email sign-in needs to be enabled by the game owner.'
    return error?.notice||'Could not connect to email sign-in. Please try again.'
  }
  function cooldown(){
    const left=Math.max(0,Math.ceil((retryAt-Date.now())/1000))
    resend.disabled=busy||left>0
    resend.textContent=left?'Resend in '+left+'s':'Resend verification email'
    if(left&&!resend.hidden&&mode==='verify')setTimeout(cooldown,1000)
  }
  function screen(next){
    mode=next
    const signup=mode==='signup',login=mode==='login',verify=mode==='verify',reset=mode==='reset'
    el('playerTitle').textContent=signup?'Join the realm':login?'Welcome back':verify?'Check your email':reset?'Reset password':'Welcome to Keystone'
    el('playerKicker').textContent='Keystone · Early Alpha'
    el('accountTabs').hidden=!login&&!signup
    el('signupMode').setAttribute('aria-pressed',String(signup))
    el('loginMode').setAttribute('aria-pressed',String(login))
    el('verificationStep').hidden=!verify
    el('accountSecret').hidden=reset
    el('resetMode').hidden=!login
    el('backToLogin').hidden=!reset&&!verify
    form.hidden=!signup&&!login&&!reset
    el('emailNote').hidden=!!offline
    password.required=!reset
    password.minLength=signup?8:1
    password.placeholder=signup?'At least 8 characters':'Enter your password'
    password.autocomplete=signup?'new-password':'current-password'
    password.value=''
    submit.textContent=signup?'Create account':login?'Log in':'Send reset email'
    intro.textContent=offline||(verify?'Open the link sent to '+auth.currentUser.email+', then come back here to enter the realm. Check your spam folder if it hasn’t arrived.':
      reset?'Enter your account email and we’ll send instructions to reset your password.':
      signup?'Create an account and verify your email to enter the realm.':
      'Log in to return to your holdings.')
    say('')
    if(verify)cooldown()
  }
  async function run(work){
    if(busy)return
    busy=true
    for(const b of buttons)b.disabled=true
    say('Connecting…')
    try{await work()}catch(e){say(explain(e))}
    finally{
      busy=false
      for(const b of buttons)b.disabled=false
      if(mode==='verify')cooldown()
    }
  }
  async function connect(user){
    const token=await user.getIdToken(true)
    const response=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json','X-Keystone-Token':token},body:'{}',redirect:'error'})
    if(!response.ok){
      const body=await response.json()
      throw {notice:body.error||'Could not verify this login.',status:response.status}
    }
    connected=true
  }
  async function start(){
    try{
      const response=await fetch('/api/account',{cache:'no-store'})
      if(!response.ok)throw Error()
      const data=await response.json()
      if(!data.config){
        offline='Email signup and login are temporarily unavailable. You can still explore all 67 counties.'
        return
      }
      sdk=await import('/keystone-auth-sdk.js?v=26')
      auth=sdk.initializeAuth(sdk.initializeApp(data.config),{persistence:[sdk.indexedDBLocalPersistence,sdk.browserLocalPersistence,sdk.browserSessionPersistence]})
      await auth.authStateReady()
      const user=auth.currentUser
      if(user&&!user.emailVerified){
        // A saved Firebase session can predate verification in a mail app.
        await user.reload()
      }
      if(user?.emailVerified)await connect(user)
      sdk.onAuthStateChanged(auth,next=>{
        if(connected&&next?.uid!==user?.uid)location.reload()
      })
    }catch(error){
      offline=explain(error)
      if(auth?.currentUser&&error?.status===401)await sdk.signOut(auth).catch(()=>{})
    }
  }
  const ready=start()
  function welcome(){
    screen(offline?'offline':auth?.currentUser&&!auth.currentUser.emailVerified?'verify':localStorageMode())
    if(offline){
      el('profileRetry').hidden=false
      el('profileRetry').onclick=()=>location.reload()
    }
  }
  function localStorageMode(){
    const view=new URLSearchParams(location.search).get('account')
    if(view==='signup'||view==='login')return view
    try{return localStorage.getItem('keystone-returning')?'login':'signup'}catch{return 'signup'}
  }
  let interacted=true
  for(const event of ['pointerdown','keydown','touchstart'])window.addEventListener(event,()=>{interacted=true},{passive:true})
  async function request(path,init={}){
    await ready
    if(!path.startsWith('/api/'))throw Error('Invalid game endpoint')
    if(!connected||!auth?.currentUser)return Response.json({error:'Log in with a verified email to play.'},{status:401})
    const headers=new Headers(init.headers)
    headers.set('X-Keystone-Token',await auth.currentUser.getIdToken())
    if(interacted&&!document.hidden){headers.set('X-Keystone-Active','1');interacted=false}
    return fetch(path,{...init,headers,redirect:'error'})
  }
  async function enter(){
    await connect(auth.currentUser)
    try{localStorage.setItem('keystone-returning','1')}catch{}
    location.reload()
  }
  async function send(){
    if(Date.now()<retryAt)return
    say('Sending verification email…')
    try{await sdk.sendEmailVerification(auth.currentUser)}
    catch(e){say('Email could not be sent. '+explain(e));return}
    retryAt=Date.now()+60000
    say('Verification email sent.')
  }
  el('signupMode').onclick=()=>screen('signup')
  el('loginMode').onclick=()=>screen('login')
  el('resetMode').onclick=()=>screen('reset')
  el('backToLogin').onclick=()=>run(async()=>{
    if(auth.currentUser)await sdk.signOut(auth)
    retryAt=0
    screen('login')
  })
  el('playerLogout').onclick=()=>run(async()=>{await sdk.signOut(auth);location.reload()})
  el('playerDialog').addEventListener('close',()=>{password.value=''})
  resend.onclick=()=>run(send)
  function checkVerification(automatic=false){
    if(!auth?.currentUser||mode!=='verify'||busy)return
    return run(async()=>{
      await auth.currentUser.reload()
      if(!auth.currentUser.emailVerified){
        say(automatic?'Check your inbox for the verification link.':'This address is still unverified. Open the email link first.')
        return
      }
      await enter()
    })
  }
  el('checkEmail').onclick=()=>checkVerification()
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&el('playerDialog').open)checkVerification(true)
  })
  form.onsubmit=event=>{
    event.preventDefault()
    if(!auth||form.hidden||busy)return
    run(async()=>{
      const address=email.value.trim()
      if(mode==='reset'){
        try{await sdk.sendPasswordResetEmail(auth,address)}
        catch(e){if(e.code!=='auth/user-not-found')throw e}
        screen('login')
        say('If this email has an account, check your inbox for a password reset link.')
        return
      }
      const signup=mode==='signup'
      const operation=signup?sdk.createUserWithEmailAndPassword:sdk.signInWithEmailAndPassword
      const pending=operation(auth,address,password.value)
      password.value=''
      const {user}=await pending
      if(user.emailVerified){await enter();return}
      screen('verify')
      if(signup)await send()
    })
  }
  return {ready,request,welcome,get active(){return connected}}
})()
