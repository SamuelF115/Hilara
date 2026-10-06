export const THEME_KEY = "tt-theme";

/** Script que corre antes de pintar (evita el parpadeo blanco al cargar en modo oscuro). */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}")||"auto";var d=p==="dark"||(p==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;
