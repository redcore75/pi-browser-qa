/** 사용자에게 보이는 문구는 영어가 기본이고 BROWSER_QA_LANG=ko 면 한국어다. */
export const t = (en: string, ko: string) => (process.env.BROWSER_QA_LANG === 'ko' ? ko : en)
