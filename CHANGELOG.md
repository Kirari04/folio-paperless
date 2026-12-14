# Changelog

## [0.5.0](https://github.com/Kirari04/folio-paperless/compare/v0.4.0...v0.5.0) (2026-12-14)


### Features

* **ui:** redesign Folio navigation, document review, scanning and uploads ([#67](https://github.com/Kirari04/folio-paperless/issues/67)) ([361c875](https://github.com/Kirari04/folio-paperless/commit/361c8752ee81ca029655d95e2484fa81dc10d24c))

## [0.4.0](https://github.com/Kirari04/folio-paperless/compare/v0.3.5...v0.4.0) (2026-12-13)


### Features

* **auth:** Open a connection link to fill in server details, then review them before saving. ([#50](https://github.com/Kirari04/folio-paperless/issues/50)) ([d53c46f](https://github.com/Kirari04/folio-paperless/commit/d53c46f7d3ad6007c729a03ea20b7682ac93b3d0))
* **i18n:** Use Folio in French. ([#48](https://github.com/Kirari04/folio-paperless/issues/48)) ([adc3d12](https://github.com/Kirari04/folio-paperless/commit/adc3d122a1f14396e6b4fe265755e4c58d198bb8))
* **library:** See Paperless thumbnails on document cards, with an illustrated fallback when a preview is unavailable. ([#51](https://github.com/Kirari04/folio-paperless/issues/51)) ([4426110](https://github.com/Kirari04/folio-paperless/commit/4426110ba41b633a30f59476c81e819d3e81d331))
* **pdf:** Search for documents to merge and see the closest matches first. ([#54](https://github.com/Kirari04/folio-paperless/issues/54)) ([dc4a4d4](https://github.com/Kirari04/folio-paperless/commit/dc4a4d4bc279b3611a5e302091016d3daadd4b14))
* **scan:** Choose whether the scanner opens automatically when you tap Scan. ([#53](https://github.com/Kirari04/folio-paperless/issues/53)) ([fc6e325](https://github.com/Kirari04/folio-paperless/commit/fc6e3252d86c3e756c85eeb9e328c87a59802333))
* **scanner:** Scan up to 20 pages offline on Android with the manual camera. Adjust corners, rotate, retake, and reorder pages before saving one PDF. ([#62](https://github.com/Kirari04/folio-paperless/issues/62)) ([1369a62](https://github.com/Kirari04/folio-paperless/commit/1369a62c908beeb732298e880ea8e81cdf3c59b3))
* **upload:** Reuse tags, correspondent, and document type from the previous upload when scanning a batch. ([#52](https://github.com/Kirari04/folio-paperless/issues/52)) ([514fed9](https://github.com/Kirari04/folio-paperless/commit/514fed91cb18245bf5d17bab9de2df9ccafa76ea))


### Bug Fixes

* **auth:** Avoid unnecessary session refreshes when the same credentials are supplied again. ([#58](https://github.com/Kirari04/folio-paperless/issues/58)) ([ca94bb3](https://github.com/Kirari04/folio-paperless/commit/ca94bb3d7155c16420918560ec91d084aefeaa3c))
* **inbox:** Recognize inbox tags by their Paperless setting, regardless of the tag name. ([#59](https://github.com/Kirari04/folio-paperless/issues/59)) ([ea6af06](https://github.com/Kirari04/folio-paperless/commit/ea6af06dd8298c4e53059432595d8d283cb9685d))
* **pdf:** Avoid rendering the same page thumbnail repeatedly in the PDF editor. ([#55](https://github.com/Kirari04/folio-paperless/issues/55)) ([04f66ba](https://github.com/Kirari04/folio-paperless/commit/04f66ba4e55950d9b99f9d977a0c3fe0b687db64))
* **search:** Show authentication and API version errors instead of displaying stale search results. ([#47](https://github.com/Kirari04/folio-paperless/issues/47)) ([e70a9e6](https://github.com/Kirari04/folio-paperless/commit/e70a9e6432bdfeb7415ecb51c2e27171bbdcb641))
* **ui:** Keep text fields above the keyboard in document tools and file actions. ([#57](https://github.com/Kirari04/folio-paperless/issues/57)) ([3b13305](https://github.com/Kirari04/folio-paperless/commit/3b1330569ddfe92c2a9c283c90a488accc0534ca))
* **workspace:** Keep document tools open when returning to Folio from the background. ([#56](https://github.com/Kirari04/folio-paperless/issues/56)) ([da7017f](https://github.com/Kirari04/folio-paperless/commit/da7017fbbd5220cef886e071bcafec51b8dd1922))

## [0.3.5](https://github.com/Kirari04/folio-paperless/compare/v0.3.4...v0.3.5) (2026-08-13)


### Bug Fixes

* **uploads:** recover unavailable processing tasks ([#45](https://github.com/Kirari04/folio-paperless/issues/45)) ([83aab31](https://github.com/Kirari04/folio-paperless/commit/83aab31e98b0d9dd7766592e17ae8de24e8e59c6))

## [0.3.4](https://github.com/Kirari04/folio-paperless/compare/v0.3.3...v0.3.4) (2026-08-13)


### Bug Fixes

* **android:** improve compact layout and dark contrast ([#43](https://github.com/Kirari04/folio-paperless/issues/43)) ([22c58c1](https://github.com/Kirari04/folio-paperless/commit/22c58c172fb213aa92e153e1f6b600eaef811938))

## [0.3.3](https://github.com/Kirari04/folio-paperless/compare/v0.3.2...v0.3.3) (2026-08-06)


### Bug Fixes

* stabilize document files and background tasks ([#39](https://github.com/Kirari04/folio-paperless/issues/39)) ([4c2e0fb](https://github.com/Kirari04/folio-paperless/commit/4c2e0fbdca95577bb6a2f5a16c8d461a18040b18))

## [0.3.2](https://github.com/Kirari04/folio-paperless/compare/v0.3.1...v0.3.2) (2026-08-06)


### Bug Fixes

* polish theme, updates, and document actions ([#37](https://github.com/Kirari04/folio-paperless/issues/37)) ([d14af06](https://github.com/Kirari04/folio-paperless/commit/d14af064e72cc458915c8523e5b11f842ea007f1))

## [0.3.1](https://github.com/Kirari04/folio-paperless/compare/v0.3.0...v0.3.1) (2026-08-03)


### Bug Fixes

* **auth:** recover biometric unlock after resume ([4debda6](https://github.com/Kirari04/folio-paperless/commit/4debda6b129fdbf8ecf57652940ae1b5826c7516))

## [0.3.0](https://github.com/Kirari04/folio-paperless/compare/v0.2.0...v0.3.0) (2026-08-03)


### Features

* add advanced viewer and Paperless 3 workflows ([#22](https://github.com/Kirari04/folio-paperless/issues/22), [#23](https://github.com/Kirari04/folio-paperless/issues/23)) ([2a1cd77](https://github.com/Kirari04/folio-paperless/commit/2a1cd7750d795ccc695f93ba001d33b582997a87))
* add bulk library and catalog workflows ([#17](https://github.com/Kirari04/folio-paperless/issues/17), [#19](https://github.com/Kirari04/folio-paperless/issues/19)) ([7f06b26](https://github.com/Kirari04/folio-paperless/commit/7f06b263727310dbfb7c9460990ec2f53ecc8c7a))
* add durable intake, uploads, and task center ([#14](https://github.com/Kirari04/folio-paperless/issues/14), [#16](https://github.com/Kirari04/folio-paperless/issues/16), [#18](https://github.com/Kirari04/folio-paperless/issues/18)) ([6fc7358](https://github.com/Kirari04/folio-paperless/commit/6fc7358237b3924d811a98c9bb9e8c3618cf3a7c))
* add localized platform integrations and distribution ([#15](https://github.com/Kirari04/folio-paperless/issues/15), [#20](https://github.com/Kirari04/folio-paperless/issues/20), [#21](https://github.com/Kirari04/folio-paperless/issues/21)) ([090f1d0](https://github.com/Kirari04/folio-paperless/commit/090f1d0e36b5a731a3e8fcde11e29659ec560d53))
* add profile-scoped data and API foundations ([#15](https://github.com/Kirari04/folio-paperless/issues/15), [#18](https://github.com/Kirari04/folio-paperless/issues/18), [#20](https://github.com/Kirari04/folio-paperless/issues/20), [#23](https://github.com/Kirari04/folio-paperless/issues/23)) ([add02b5](https://github.com/Kirari04/folio-paperless/commit/add02b5379c17c787167fc8547a97f8efb47dda0))
* **core:** add profile-scoped auth, persistence, and offline tasks ([8b42bb7](https://github.com/Kirari04/folio-paperless/commit/8b42bb7a352be55e8fac0b73cef6064da9cfa843))
* **documents:** add bulk, catalog, viewer, and Paperless 3 workflows ([f971fad](https://github.com/Kirari04/folio-paperless/commit/f971fadde03916dee9ca4ce981eebd896bbf2793))
* **intake:** add durable shared-file uploads and scan presets ([e817fe7](https://github.com/Kirari04/folio-paperless/commit/e817fe7796cec52cc73f710d66df9236e22f1557))
* **ios:** add AltStore and SideStore distribution ([#26](https://github.com/Kirari04/folio-paperless/issues/26)) ([2166643](https://github.com/Kirari04/folio-paperless/commit/216664347245d42ca540586a01301de0ea122085))
* **ios:** harden app for unsigned GitHub releases ([#13](https://github.com/Kirari04/folio-paperless/issues/13)) ([79edb44](https://github.com/Kirari04/folio-paperless/commit/79edb4459f21819b6a6c34e620727a00c0d4b7cf))
* **platform:** add localization, OS integrations, and distribution ([c794a35](https://github.com/Kirari04/folio-paperless/commit/c794a35f3373cbfb137228a7a9e28d911a836e51))
* ship profiles, intake, workflows, and platform integrations ([2372230](https://github.com/Kirari04/folio-paperless/commit/2372230c4f3332b8d085a3a83f471b37d20c5abe))


### Bug Fixes

* **android:** avoid unresolved Material theme color ([#20](https://github.com/Kirari04/folio-paperless/issues/20)) ([e0ce02f](https://github.com/Kirari04/folio-paperless/commit/e0ce02f61abdbf9bd22950a7502dcd981a476c95))
* **auth:** validate iOS client certificate chains ([#15](https://github.com/Kirari04/folio-paperless/issues/15)) ([4577fd4](https://github.com/Kirari04/folio-paperless/commit/4577fd41017947e95457d3d25fec3b0fd59ba0f9))
* **ci:** configure Metro for SQLite web export ([#18](https://github.com/Kirari04/folio-paperless/issues/18)) ([35aa16a](https://github.com/Kirari04/folio-paperless/commit/35aa16a4cc0df95c3168553f9dc116bb5648f5cc))
* **ci:** verify self-signed Android upload keys ([#21](https://github.com/Kirari04/folio-paperless/issues/21)) ([8eda336](https://github.com/Kirari04/folio-paperless/commit/8eda3365d33c970ab0282772dd3e2ed6971aee59))
* **core:** harden profile authority and workspace capabilities ([#15](https://github.com/Kirari04/folio-paperless/issues/15) [#18](https://github.com/Kirari04/folio-paperless/issues/18) [#23](https://github.com/Kirari04/folio-paperless/issues/23)) ([8f87ec5](https://github.com/Kirari04/folio-paperless/commit/8f87ec5212fe13e96649a7d94934d9bf1f5748ad))
* **core:** keep upload owner validation in foundation ([#15](https://github.com/Kirari04/folio-paperless/issues/15) [#16](https://github.com/Kirari04/folio-paperless/issues/16)) ([3e7ab75](https://github.com/Kirari04/folio-paperless/commit/3e7ab750b3969919ed816a271b4ca4ac8971c705))
* **intake:** preserve reconnect-mode intake and upload semantics ([#14](https://github.com/Kirari04/folio-paperless/issues/14) [#16](https://github.com/Kirari04/folio-paperless/issues/16)) ([c13c72f](https://github.com/Kirari04/folio-paperless/commit/c13c72f29778adbaf45923e4722a14598c829154))
* **ios:** declare reviewed sideload entitlements ([fe25cc8](https://github.com/Kirari04/folio-paperless/commit/fe25cc811996e0ac0d5ed7c5d34183888151c3a0))
* **ios:** simplify platform module definition ([1b42c07](https://github.com/Kirari04/folio-paperless/commit/1b42c07a01cd3537216cb4719059343d334d9c9c))
* **platform:** harden native routing, colors, sharing, and docs ([#20](https://github.com/Kirari04/folio-paperless/issues/20) [#21](https://github.com/Kirari04/folio-paperless/issues/21)) ([9b2a86f](https://github.com/Kirari04/folio-paperless/commit/9b2a86f5a0d50ace3bf2216dd5c9b24aff5eda2f))
* **theme:** refresh Android semantic colors safely ([#20](https://github.com/Kirari04/folio-paperless/issues/20)) ([6425053](https://github.com/Kirari04/folio-paperless/commit/6425053c628359a398d973d9d7a0fd105a693499))
* **theme:** restore light mode and animate settings selectors ([#20](https://github.com/Kirari04/folio-paperless/issues/20)) ([c0c1381](https://github.com/Kirari04/folio-paperless/commit/c0c138165f7ec59bfba652baa27d720a96413720))
* **workflows:** verify owner and permission mutations ([#17](https://github.com/Kirari04/folio-paperless/issues/17) [#19](https://github.com/Kirari04/folio-paperless/issues/19) [#23](https://github.com/Kirari04/folio-paperless/issues/23)) ([7915a52](https://github.com/Kirari04/folio-paperless/commit/7915a525c78789d779bd086daa49f76e820c76f4))

## [0.2.0](https://github.com/Kirari04/folio-paperless/compare/v0.1.0...v0.2.0) (2026-08-01)


### Features

* add verified GitHub release updates ([#10](https://github.com/Kirari04/folio-paperless/issues/10)) ([e0d031b](https://github.com/Kirari04/folio-paperless/commit/e0d031bf10d962c2cb9bbe78705b398ae11f3a6f))
* ship verified updates and document workflow polish ([3a3a7f6](https://github.com/Kirari04/folio-paperless/commit/3a3a7f6e7c20772a44d6e5b6ec14135f5d3ec7b0))
* **ui:** add catalog quick-create ([8ca4874](https://github.com/Kirari04/folio-paperless/commit/8ca48746430fdf7f9c872c9ffea62801909089a1))
* **ui:** add document detail refresh ([4afa7e0](https://github.com/Kirari04/folio-paperless/commit/4afa7e0530152a3ad30d3b1b7cdff8cfd96760df))
* **ui:** polish document processing and metadata editing ([4b50f6d](https://github.com/Kirari04/folio-paperless/commit/4b50f6d6d73858e5e31e620358dc24805476b324))


### Bug Fixes

* **ci:** accept Android signer digest formats ([8e6e424](https://github.com/Kirari04/folio-paperless/commit/8e6e4244e3a4a9fb701a4fbb2b92501cdebdafc8))
* **ui:** gate document actions while processing ([8869031](https://github.com/Kirari04/folio-paperless/commit/8869031165b44ab96660d6fe5890055f0ee831ea))
* **ui:** smooth processed document handoff ([81d4d29](https://github.com/Kirari04/folio-paperless/commit/81d4d29c53ce6a3d52abee42561cbb48a11e7c49))

## 0.1.0 (2026-08-01)


### Features

* launch Folio for Paperless ([ac8e3b2](https://github.com/Kirari04/folio-paperless/commit/ac8e3b2513dc5c3df5e989c79248156dc4f9c0e8))


### Bug Fixes

* **ci:** honor forced manifest release versions ([deb60a2](https://github.com/Kirari04/folio-paperless/commit/deb60a2567186a8593f51937cbc3f497ad866e57))

## Changelog

Notable changes to Folio for Paperless are recorded here. This file is maintained by Release
Please from Conventional Commit pull-request titles.
