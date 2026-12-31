(function(){
  function getTelegramWebApp(){
    return window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  }

  function call(name, input){
    return new Promise((resolve,reject)=>{
      const api=getTelegramWebApp();
      if(!api){
        const e=new Error('محیط رسمی Telegram WebApp شناسایی نشد. Mini App را از داخل تلگرام باز کن.');
        e.code='TELEGRAM_WEBAPP_NOT_AVAILABLE';
        reject(e);
        return;
      }
      if(!api.Serverless || typeof api.Serverless.call!=='function'){
        const e=new Error('رابط Telegram Serverless در این نسخه از محیط تلگرام در دسترس نیست.');
        e.code='TELEGRAM_SERVERLESS_API_NOT_AVAILABLE';
        reject(e);
        return;
      }

      let settled=false;
      const timer=setTimeout(()=>{
        if(settled)return;
        settled=true;
        const e=new Error('پاسخی از سرور تلگرام دریافت نشد؛ اتصال یا انتشار endpoint را بررسی کن.');
        e.code='SERVERLESS_TIMEOUT';
        reject(e);
      },20000);

      try{
        api.Serverless.call(name,input||{},(error,result)=>{
          if(settled)return;
          settled=true;
          clearTimeout(timer);
          if(error){
            const parameters=error.parameters||{};
            const e=new Error(error.message||'درخواست احراز هویت توسط Telegram Serverless رد شد.');
            e.code=parameters.code||error.type||'ENDPOINT_FAILED';
            e.type=error.type||'';
            e.status=error.status||0;
            reject(e);
            return;
          }
          if(!result || result.telegramId===undefined || result.telegramId===null){
            const e=new Error('Endpoint پاسخ داد، اما شناسه تلگرام در پروفایل وجود ندارد.');
            e.code='PROFILE_RESPONSE_INVALID';
            reject(e);
            return;
          }
          resolve(result);
        });
      }catch(error){
        if(!settled){
          settled=true;
          clearTimeout(timer);
          error.code=error.code||'SERVERLESS_CALL_EXCEPTION';
          reject(error);
        }
      }
    });
  }

  window.BOTIFY_AUTH={
    getProfile:function(){
      return call('getProfile',{});
    }
  };
})();