export const THEME_STORAGE_KEY = "theme";

// Runs inline in <head> before paint so a saved dark choice never flashes light.
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;
