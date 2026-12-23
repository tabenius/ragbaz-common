# Interface languages: one list for every RAGBAZ site

Pieces, Dash, Rebekah, RebSync and www.ragbaz offer the **same language
choice**, from [`src/languages.js`](../src/languages.js)
(`@ragbaz/common/languages`). The list was decided on 2026-12-23: Sweden's
national minority languages and the large world languages, together with the
languages many people in Sweden speak. Swedish is the source language.

| Group | Languages |
| --- | --- |
| Source | Swedish |
| National minority languages (lag 2009:724) | Finnish, Yiddish, Meänkieli, Romani chib, Northern, Lule and Southern Sami |
| Languages many people in Sweden speak | Arabic, Bosnian/Croatian/Serbian, Dari, Persian, Kurmanji, Sorani, Pashto, Polish, Somali, Albanian, Tigrinya, Turkish, Ukrainian |
| Large world languages | English, French, Chinese (Simplified), Russian, Spanish, German |

## How a site uses it

- **Show the whole list**, grouped as above (`pickerGroups`), also languages
  the site has no texts for yet. Mark those, and show them in their fallback
  chain (`fallbackChain`, always ending in Swedish). A site says which
  languages it has texts for (`available`); that is the only per-site part.
- **Choose** with `chooseLanguage`: `?lang=` in the address, then the site's
  stored choice (`localStorage` key `ragbaz.language`), then the first browser
  language the site has texts for, then the site's default.
- **Store only an explicit choice**, never the browser's guess, under
  `ragbaz.language`.
- **Carry the choice across sites** with `withLanguage(href, code)` on links to
  another RAGBAZ site. Each site keeps its own storage: no shared cookie,
  nothing sent to a server.
- Set `<html lang dir>` from the language (`dir` is `rtl` for Arabic, Dari,
  Persian, Pashto, Sorani and Yiddish).
- Texts are machine-translated until a native speaker reviews them; say so on
  the page in the chosen language.
- Documents sent to Swedish authorities stay in Swedish whatever the interface
  language.

Changing the list is a change to this file and `src/languages.js`; sites take it
by updating their pin.
