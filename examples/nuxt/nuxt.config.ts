export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxtjs/i18n", "glosslint/nuxt"],
  i18n: {
    defaultLocale: "en",
    locales: [
      { code: "en", file: "en.yml" },
      { code: "fr", file: "fr.yml" },
    ],
  },
  compatibilityDate: "2026-11-01",
});
