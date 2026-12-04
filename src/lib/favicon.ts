export const FAVICON_LIGHT_UI = '/favicon.svg'
export const FAVICON_DARK_UI = '/favicon-dark.svg'

export const faviconScript = `(function(){try{var q=window.matchMedia('(prefers-color-scheme: dark)');var s=function(){var l=document.querySelector('link[rel="icon"][type="image/svg+xml"]');if(l)l.setAttribute('href',q.matches?'${FAVICON_DARK_UI}':'${FAVICON_LIGHT_UI}');};s();q.addEventListener('change',s);}catch(e){}})();`
