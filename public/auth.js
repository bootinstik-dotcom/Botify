(function(){
  const api=window.Telegram&&window.Telegram.WebApp;
  function call(name,input){
    return new Promise((resolve,reject)=>{
      if(!api||!api.Serverless||typeof api.Serverless.call!=='function'){
        const e=new Error('Telegram Serverless SDK در این صفحه در دسترس نیست.');
        e.code='SERVERLESS_SDK_UNAVAILABLE';
        reject(e);
        return;
      }
      let settled=false;
      const timer=setTimeout(()=>{
        if(settled)return;
        settled=true;
        const e=new Error('سرور تلگرام در مهلت مقرر پاسخ نداد. دوباره تلاش کن.');
        e.code='SERVERLESS_TIMEOUT';
        reject(e);
      },12000);
      try{
        api.Serverless.call(name,input||{},(error,result)=>{
          if(settled)return;
          settled=true;
          clearTimeout(timer);
          if(error){
            const code=error.parameters&&error.parameters.code||error.type||'ENDPOINT_FAILED';
            const e=new Error(error.message||'تأیید هویت توسط تلگرام انجام نشد.');
            e.code=code;
            e.type=error.type||'';
            e.status=error.status||0;
            reject(e);
            return;
          }
          resolve(result);
        });
      }catch(error){
        if(!settled){settled=true;clearTimeout(timer);reject(error);}
      }
    });
  }
  window.BOTIFY_AUTH={
    getProfile:async function(){
      const profile=await call('getProfile',{});
      if(!profile||!profile.telegramId) {
        const e=new Error('پاسخ پروفایل از سرور معتبر نیست.');
        e.code='PROFILE_RESPONSE_INVALID';
        throw e;
      }
      return profile;
    }
  };
})();