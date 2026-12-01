// One document keeps the incumbent account controller and browser draft scope.
// The informational pages use a shadow root so their styles cannot alter tools.
(() => {
  const host=document.getElementById('site-home');
  const root=host.attachShadow({mode:'open'});
  const style=document.createElement('link');
  style.rel='stylesheet';style.href='src/home.css?v=20261201-account-avatar';
  root.append(style,document.getElementById('site-home-template').content.cloneNode(true));
  const visible=()=>document.documentElement.dataset.siteView==='home';
  let starting=false;
  const homeScroll=()=>root.querySelector('#home-content');
  const accountButton=root.querySelector('[data-open-account]');
  accountButton.innerHTML='<span class="home-account-avatar" aria-hidden="true" hidden><img alt="" decoding="async" hidden><svg class="home-account-placeholder" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg></span><span class="home-account-name">登录</span><svg class="home-account-chevron" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="m6 9 6 6 6-6"/></svg>';
  const avatar=accountButton.querySelector('.home-account-avatar');
  const avatarImage=avatar.querySelector('img');
  const avatarPlaceholder=avatar.querySelector('.home-account-placeholder');
  const accountName=accountButton.querySelector('.home-account-name');
  const accountChevron=accountButton.querySelector('.home-account-chevron');
  let currentAvatarSource='';
  const showAvatarFallback=()=>{avatarImage.hidden=true;avatarPlaceholder.removeAttribute('hidden');};
  avatarImage.addEventListener('load',()=>{
    if(avatarImage.complete&&avatarImage.naturalWidth&&avatarImage.currentSrc===avatarImage.src){
      avatarImage.hidden=false;avatarPlaceholder.setAttribute('hidden','');
    }
  });
  avatarImage.addEventListener('error',showAvatarFallback);
  function updateAccount(){
    const button=accountButton;
    const user=cloudState.user;
    // Use this account's profile, even while the editor displays a sample draft.
    const profile=user&&activeStorageScope===accountScope(user.id)?loadStoredAuthorProfile():null;
    const metadata=user?.user_metadata||{};
    const name=[profile?.displayName,metadata.full_name,metadata.name,metadata.user_name,user?.email?.split('@')[0]]
      .map(value=>String(value||'').trim()).find(Boolean)||'已登录';
    const ownScope=user&&activeStorageScope===accountScope(user.id);
    const avatarSource=user?[ownScope?cloudState.profileAvatarUrl:'',profile?.avatar!==sampleAvatar?profile?.avatar:'',metadata.avatar_url,metadata.picture]
      .map(value=>String(value||'').trim()).find(Boolean)||'':'';
    accountName.textContent=user?name:'登录';
    avatar.hidden=!user;
    accountChevron.toggleAttribute('hidden',!user);
    button.classList.toggle('is-signed-in',Boolean(user));
    if(avatarSource!==currentAvatarSource){
      currentAvatarSource=avatarSource;
      showAvatarFallback();
      if(avatarSource)avatarImage.src=avatarSource;else avatarImage.removeAttribute('src');
    }
    button.setAttribute('aria-label',user?`当前账号：${name}，管理或切换账号`:'登录 / 注册');
    if(user)button.title=name;else button.removeAttribute('title');
    button.hidden=LOCAL_DEPLOYMENT_MODE;
  }
  function showHome(){
    saveState();
    document.documentElement.dataset.siteView='home';
    updateAccount();
    root.querySelector('.home-nav button[data-page="home"]').click();
  }
  async function start(button){
    if(starting)return;
    starting=true;button.setAttribute('aria-busy','true');
    try{
      await window.wtpAccountReady;
      document.documentElement.dataset.siteView='workspace';
      history.pushState(null,'','#workspace');
      document.title=LOCAL_DEPLOYMENT_MODE?'写了就发（本地版）':'写了就发 | Write Then Publish';
      applyPanelLayout();
      await render();
      let needsGuide=true;
      try{needsGuide=localStorage.getItem(ONBOARDING_STORAGE_KEY)!=='completed';}catch{}
      if(needsGuide){
        await showGuideProjectForDemo();
        onboardingMode='first-run';showOnboardingStep(0);
      }
      window.wtpNativeCanvasPreview?.refreshLayout();
    }finally{starting=false;button.removeAttribute('aria-busy');}
  }
  root.addEventListener('click',async event=>{
    const create=event.target.closest('[data-start-creation]');
    if(create){event.preventDefault();void start(create);return;}
    const account=event.target.closest('[data-open-account]');
    if(account){
      event.preventDefault();const scroll=homeScroll().scrollTop;
      await window.wtpAccountReady;
      openAccountModal();
      homeScroll().scrollTop=scroll;
    }
  });
  document.addEventListener('click',event=>{
    if(event.target.closest('.reference-brand')){event.preventDefault();showHome();}
  });
  const accountObserver=new MutationObserver(()=>updateAccount());
  document.addEventListener('DOMContentLoaded',()=>{
    updateAccount();
    accountObserver.observe(document.getElementById('accountButtonLabel'),{childList:true,subtree:true,characterData:true});
  },{once:true});
  window.addEventListener('popstate',()=>{
    const workspace=location.hash==='#workspace';
    document.documentElement.dataset.siteView=workspace?'workspace':'home';
    if(workspace){applyPanelLayout();void render();}
  });
  window.wtpSiteHome={isVisible:visible,show:showHome};
})();
