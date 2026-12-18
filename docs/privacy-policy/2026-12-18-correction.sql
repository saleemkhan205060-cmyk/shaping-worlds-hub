-- Privacy Policy correction (prepared 18 Dec 2026, NOT applied).
-- The policy text lives in public.app_settings (id = 1) and is shared by the
-- preview and the published app, so this takes effect the moment it runs.
-- Apply it together with publishing: until then the published website still
-- sends the email address to LogRocket and the released Android app still
-- records sessions and shows no consent form, so the current text is the
-- accurate one for the live app.
-- The UPDATE changes nothing unless all three original paragraphs are found.

UPDATE public.app_settings
SET privacy_policy = replace(replace(replace(privacy_policy,
  $o1$LogRocket: LogRocket provides session replay and technical diagnostics. Depending on use, it receives page and interface activity, network and console diagnostics and errors. For signed-in users, we also send the account identifier and email address to associate diagnostics with the account. LogRocket's privacy policy is available at https://logrocket.com/privacy/.$o1$,
  $n1$LogRocket: on the website, LogRocket provides session replay and technical diagnostics. It records page layout, clicks, navigation and errors. All on-screen text and everything you type are masked before they leave your browser, and the contents of requests and responses and any search text in page addresses are removed. For signed-in users, we send only the account identifier to associate diagnostics with the account; we do not send your email address. Session recording is disabled in the VIP Life Android app. LogRocket's privacy policy is available at https://logrocket.com/privacy/.$n1$),
  $o2$Google AdMob: the Android app uses Google AdMob to request, display and measure native ads in the Marriage section. Google receives advertising requests and ad interaction information. The website does not load this native ad plugin. Google's privacy policy is available at https://policies.google.com/privacy.$o2$,
  $n2$Google AdMob: the Android app uses Google AdMob to request, display and measure native ads in the Marriage section. Google receives advertising requests and ad interaction information. When the app starts, and before any ad is requested, it asks Google's consent service whether a consent choice is required where you live. If it is, Google's consent form is shown so that you can consent, refuse or manage your choices. Ads are requested only after Google's consent service confirms that they may be. Where a consent choice applies to you, you can change it at any time in the Android app under Account Settings > Privacy choices. The website does not load this native ad plugin. Google's privacy policy is available at https://policies.google.com/privacy.$n2$),
  $o3$Your browser or device settings may provide controls for these technologies.$o3$,
  $n3$Your browser or device settings may provide controls for these technologies. In the Android app, ad consent choices are made through Google's consent form, as described under Google AdMob above.$n3$)
WHERE id = 1
  AND position($o1$we also send the account identifier and email address$o1$ in privacy_policy) > 0
  AND position($o2$Google receives advertising requests and ad interaction information. The website does not load$o2$ in privacy_policy) > 0
  AND position($o3$Your browser or device settings may provide controls for these technologies.$o3$ in privacy_policy) > 0;

-- Rollback: run the same statement with each old/new pair swapped.
