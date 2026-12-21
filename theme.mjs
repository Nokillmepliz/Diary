export const themeKey = "quiet-day-theme";

// Подключаем до стилей, чтобы сохранённая тёмная тема не мигала светлой.
export const themeBootstrap = `try{if(localStorage.getItem(${JSON.stringify(themeKey)})==="dark"){document.documentElement.dataset.theme="dark"}}catch{}`;
