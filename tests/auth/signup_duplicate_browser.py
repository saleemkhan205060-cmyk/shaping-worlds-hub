"""Duplicate-email Sign Up check. The signup request is answered locally, so no
account is created. Copy to its own /tmp/browser folder and run against the dev server."""
import asyncio, json
from playwright.async_api import async_playwright, expect

MESSAGE = 'This email is already registered. Please Sign In.'
CASES = {
    'placeholder user (email confirmation on)': (200, {'user': {'id': '00000000-0000-4000-8000-000000000098', 'email': 'taken@example.com', 'identities': []}, 'session': None}),
    'already-exists error': (422, {'code': 422, 'error_code': 'user_already_exists', 'msg': 'User already registered'}),
}

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for name, (status, body) in CASES.items():
            page = await browser.new_page(viewport={'width': 1280, 'height': 1800})
            signups = []
            async def handle(route, request, status=status, body=body):
                signups.append(json.loads(route.request.post_data))
                await route.fulfill(status=status, content_type='application/json', body=json.dumps(body))
            await page.route('**/auth/v1/signup*', handle)
            await page.goto('http://localhost:8080/auth')
            await page.get_by_role('button', name='Create an account', exact=True).click()
            name_box = page.get_by_label('Full Name', exact=True)
            if not await name_box.count():
                print(await page.locator('body').aria_snapshot()); raise SystemExit(1)
            await name_box.fill('Duplicate Tester')
            await page.get_by_label('Age', exact=True).select_option('30')
            await page.get_by_label('Gender', exact=True).select_option('Male')
            await page.get_by_role('button', name='Select Country').click()
            dialog = page.get_by_role('dialog')
            await dialog.get_by_role('combobox').fill('Kenya')
            await dialog.get_by_role('option', name='Kenya', exact=True).click()
            await page.get_by_placeholder('Email', exact=True).fill('taken@example.com')
            await page.get_by_placeholder('Password (min 6 chars)').fill('secret-pass-1')
            await page.get_by_role('button', name='Next', exact=True).click()
            await expect(page.get_by_test_id('signup-terms-text')).to_be_visible()
            await page.get_by_role('checkbox').click()
            await page.get_by_role('button', name='Create Account').click()
            await expect(page.get_by_text(MESSAGE, exact=True)).to_be_visible()
            await expect(page.get_by_text('Account created', exact=False)).to_have_count(0)
            # Back on the Sign Up form with the details kept and the Sign In link available.
            await expect(page.get_by_placeholder('Email', exact=True)).to_have_value('taken@example.com')
            await expect(page.get_by_label('Full Name', exact=True)).to_have_value('Duplicate Tester')
            await expect(page.get_by_role('button', name='Sign in', exact=True)).to_be_visible()
            assert len(signups) == 1 and signups[0]['email'] == 'taken@example.com'
            assert '/auth' in page.url
            print(f'PASS {name}: message shown, no account created, returned to Sign Up')
            await page.close()
        await browser.close()
asyncio.run(main())
