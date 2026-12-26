"""Read-only browser regression: all account-creation requests are intercepted.
Run a copy from its own /tmp/browser folder against the existing dev server.
"""
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright, expect

expect.set_options(timeout=15000)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for native in (False, True):
            context = await browser.new_context(viewport={"width": 393, "height": 690} if native else {"width": 1280, "height": 1800})
            page = await context.new_page()
            errors, signups, legal_calls = [], [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            async def intercept(route):
                request = route.request
                if '/auth/v1/signup' in request.url:
                    signups.append(json.loads(request.post_data))
                    await route.fulfill(status=200, content_type='application/json', body=json.dumps({'user': {'id': '00000000-0000-4000-8000-000000000099', 'email': 'signup-test@example.com'}, 'session': None}))
                elif '/api/public/legal' in request.url:
                    legal_calls.append(request.url)
                    await route.fulfill(status=200, content_type='application/json', body=json.dumps({'terms': 'Complete Android Terms.\n\nFinal Android Terms paragraph.', 'privacy_policy': 'Privacy', 'app_name': 'VIP Life', 'contact_email': '', 'contact_phone': ''}))
                elif request.method not in ('GET', 'HEAD', 'OPTIONS') and ('/rest/v1/' in request.url or '/storage/v1/' in request.url or '/auth/v1/' in request.url):
                    await route.abort()
                else:
                    await route.continue_()
            await context.route('**/*', intercept)
            try:
                await page.goto('http://localhost:8080/auth', wait_until='domcontentloaded')
                await expect(page.get_by_role('heading', name='Welcome back', exact=True)).to_be_visible()
                await expect(page.get_by_role('button', name='Sign in', exact=True)).to_be_visible()
                await expect(page.get_by_role('button', name='Forgot password?', exact=True)).to_be_visible()
                await expect(page.get_by_role('button', name='Next', exact=True)).to_have_count(0)
                for label in ('Full Name', 'Age', 'Gender', 'Country'):
                    await expect(page.get_by_label(label, exact=True)).to_have_count(0)
                await page.get_by_role('button', name='Create an account', exact=True).click()
                await expect(page.get_by_role('heading', name='Create your account', exact=True)).to_be_visible()
                if native:
                    # The actual Android bundle is client-rendered, not SSR. Enable
                    # native detection only after website hydration in this simulation.
                    await page.evaluate("window.Capacitor.isNativePlatform = () => true; window.Capacitor.getPlatform = () => 'android';")
                full_name = page.get_by_label('Full Name', exact=True)
                age = page.get_by_label('Age', exact=True)
                gender = page.get_by_label('Gender', exact=True)
                country = page.get_by_role('button', name='Select Country', exact=True)
                await expect(full_name).to_be_visible()
                field_order = await page.locator('form input, form select, form button[type="button"]').evaluate_all("(elements) => elements.map((element) => element.getAttribute('aria-label') || element.getAttribute('placeholder') || element.textContent?.trim())")
                assert field_order == ['Full Name', 'Age', 'Gender', 'Select Country', 'Email', 'Password (min 6 chars)']
                age_values = await age.locator('option').evaluate_all("(options) => options.map((option) => option.value)")
                assert age_values == [''] + [str(value) for value in range(18, 101)]
                await full_name.fill('Signup Test')
                await age.select_option('24')
                await gender.select_option('Male')
                await page.get_by_placeholder('Email', exact=True).fill('signup-test@example.com')
                await page.get_by_placeholder('Password (min 6 chars)', exact=True).fill('Example-password-42')
                await page.get_by_role('button', name='Next', exact=True).click()
                await expect(page.get_by_role('heading', name='Terms & Conditions', exact=True)).to_have_count(0)
                await country.click()
                dialog = page.get_by_role('dialog')
                await expect(dialog).to_be_visible()
                await expect(dialog.get_by_role('option')).to_have_count(195)
                await dialog.get_by_role('combobox').fill('Saudi Arabia')
                await expect(dialog.get_by_role('option', name='Saudi Arabia', exact=True)).to_be_visible()
                await dialog.get_by_role('option', name='Saudi Arabia', exact=True).click()
                country_value = page.get_by_role('button', name='Saudi Arabia', exact=True)
                await expect(country_value).to_be_visible()
                await page.screenshot(path=str(Path(__file__).parent / ('android-signup.png' if native else 'website-signup.png')))
                await page.get_by_role('button', name='Next', exact=True).click()
                await expect(page.get_by_role('heading', name='Terms & Conditions', exact=True)).to_be_visible()
                article = page.get_by_test_id('signup-terms-text')
                await expect(article).to_be_visible()
                terms = await article.text_content()
                assert terms and terms.strip()
                if native:
                    assert terms == 'Complete Android Terms.\n\nFinal Android Terms paragraph.'
                    assert len(legal_calls) == 1
                else:
                    assert not legal_calls
                    legal_response = await context.request.get('http://localhost:8080/api/public/legal')
                    assert legal_response.ok
                    assert terms == (await legal_response.json())['terms']
                create = page.get_by_role('button', name='Create account', exact=True)
                agreement = page.get_by_role('checkbox', name='I have read and agree to the complete Terms & Conditions.', exact=True)
                await expect(create).to_be_disabled()
                assert not signups
                await expect(page.get_by_role('link', name='Privacy Policy', exact=True).filter(visible=True)).to_have_attribute('href', '/privacy')
                assert await article.evaluate('(el) => !!(el.compareDocumentPosition(document.querySelector("main button[role=checkbox]")) & Node.DOCUMENT_POSITION_FOLLOWING)')
                await agreement.check()
                await expect(create).to_be_enabled()
                await agreement.uncheck()
                await expect(create).to_be_disabled()
                await page.get_by_role('button', name='Back to Sign Up', exact=True).click()
                await expect(full_name).to_have_value('Signup Test')
                await expect(age).to_have_value('24')
                await expect(gender).to_have_value('Male')
                await expect(country_value).to_be_visible()
                await expect(page.get_by_placeholder('Email', exact=True)).to_have_value('signup-test@example.com')
                await expect(page.get_by_placeholder('Password (min 6 chars)', exact=True)).to_have_value('Example-password-42')
                await page.get_by_role('button', name='Next', exact=True).click()
                await expect(article).to_have_text(terms)
                await expect(create).to_be_disabled()
                await agreement.check()
                await create.click()
                await expect(page.get_by_text('Account created! Check your email to confirm.', exact=True)).to_be_visible()
                assert len(signups) == 1
                sent = signups[0]
                assert sent['email'] == 'signup-test@example.com'
                assert sent['password'] == 'Example-password-42'
                assert sent['data']['display_name'] == 'Signup Test'
                assert sent['data']['age'] == 24
                assert sent['data']['gender'] == 'Male'
                assert sent['data']['country'] == 'Saudi Arabia'
                assert not errors, errors
                await page.screenshot(path=str(Path(__file__).parent / ('android.png' if native else 'website.png')))
                print(f'PASS {"Android simulation" if native else "website"}: Sign In controls preserved; full Terms; acceptance gating; Back preserves details; only accepted signup request; no real account created; no page errors')
            except Exception:
                print(await page.locator('body').aria_snapshot())
                raise
            await context.close()
        # Missing legal content must not allow account creation.
        context = await browser.new_context(viewport={"width":393,"height":690})
        await context.route('**/api/public/legal', lambda route: route.fulfill(status=200, content_type='application/json', body='{"terms":""}'))
        page = await context.new_page()
        try:
            await page.goto('http://localhost:8080/auth', wait_until='domcontentloaded')
            await expect(page.get_by_role('heading', name='Welcome back', exact=True)).to_be_visible()
            await page.get_by_role('button', name='Create an account', exact=True).click()
            await expect(page.get_by_role('heading', name='Create your account', exact=True)).to_be_visible()
            await page.evaluate("window.Capacitor.isNativePlatform = () => true; window.Capacitor.getPlatform = () => 'android';")
            await page.get_by_label('Full Name', exact=True).fill('Signup Test')
            await page.get_by_label('Age', exact=True).select_option('24')
            await page.get_by_label('Gender', exact=True).select_option('Female')
            await page.get_by_role('button', name='Select Country', exact=True).click()
            dialog = page.get_by_role('dialog')
            await dialog.get_by_role('combobox').fill('Pakistan')
            await dialog.get_by_role('option', name='Pakistan', exact=True).click()
            await page.get_by_placeholder('Email', exact=True).fill('signup-test@example.com')
            await page.get_by_placeholder('Password (min 6 chars)', exact=True).fill('Example-password-42')
            await page.get_by_role('button', name='Next', exact=True).click()
            await expect(page.get_by_role('alert')).to_contain_text('Terms & Conditions could not be loaded.')
            await expect(page.get_by_role('button', name='Create account', exact=True)).to_be_disabled()
            await expect(page.get_by_role('checkbox', name='I have read and agree to the complete Terms & Conditions.', exact=True)).to_be_disabled()
            print('PASS missing Terms: checkbox and Create Account remain disabled')
        except Exception:
            print(await page.locator('body').aria_snapshot())
            raise
        await browser.close()

asyncio.run(main())
