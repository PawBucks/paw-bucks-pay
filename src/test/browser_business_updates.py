"""Live read-only regression: run after `lovable auth-session --json --self`.

Requires a pet-owner session and at least one visible business update.
Run with Python Playwright; never creates or changes business content.
"""
import asyncio
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        context = await signed_in_context(browser, viewport={"width": 1280, "height": 1800})
        page = await context.new_page()
        api_requests = []
        page.on("request", lambda request: api_requests.append(request)
                if "/rest/v1/community_posts?" in request.url else None)
        page.on("pageerror", lambda error: print("PAGEERROR:", error))
        try:
            await page.goto("http://localhost:8080/community", wait_until="domcontentloaded")
            await expect(page.get_by_role("heading", name="Life is better with pets.", exact=True)).to_be_visible()
            await expect(page.get_by_role("heading", name="From local businesses", exact=True)).to_be_visible()
            request = api_requests[0]
            origin = urlsplit(request.url)
            base = f"{origin.scheme}://{origin.netloc}/rest/v1/"
            headers = await request.all_headers()
            headers = {key: headers[key] for key in ("apikey", "authorization") if key in headers}

            async def read(table, params):
                response = await context.request.get(base + table, params=params, headers=headers)
                assert response.ok, f"Read failed for {table}: {response.status}"
                return await response.json()

            updates = await read("merchant_updates", {"select": "id,title,merchant_id,is_hidden,expires_at", "order": "created_at.desc"})
            assert updates, "A visible business update is required for this regression check"
            businesses = await read("merchants_public", {"select": "id,approval_status,is_paused"})
            visible_ids = {row["id"] for row in businesses if row["approval_status"] == "approved" and row["is_paused"] is False}
            assert all(not row["is_hidden"] and row["merchant_id"] in visible_ids for row in updates), "Hidden or disabled business update leaked"
            update = updates[0]
            posts = await read("community_posts", {"select": "id,merchant_id,is_hidden,author_name", "merchant_update_id": "eq." + update["id"]})
            assert len(posts) == 1 and not posts[0]["is_hidden"], "Visible update must have a readable Community post"
            post = posts[0]
            card = page.get_by_role("article").filter(has_text=update["title"]).filter(has=page.get_by_role("button", name="Comments", exact=True))
            await expect(card).to_be_visible()
            await expect(card.get_by_role("button", name=post["author_name"], exact=True)).to_be_visible()
            print("check 1 ok: pet owner sees the business update in the feed")
            await card.get_by_role("button", name="Comments", exact=True).click()
            await expect(card.get_by_role("textbox", name="Write a comment", exact=True)).to_be_visible()
            await read("community_comments", {"select": "id", "post_id": "eq." + post["id"]})
            await read("community_likes", {"select": "post_id", "post_id": "eq." + post["id"]})
            print("check 2 ok: comments open and engagement reads succeed")
            await expect(page.get_by_role("complementary").get_by_text(update["title"], exact=True)).to_be_visible()
            print("check 3 ok: local-business sidebar displays the same update")
            await page.goto("http://localhost:8080/merchant/" + update["merchant_id"], wait_until="domcontentloaded")
            await expect(page.get_by_text(update["title"], exact=True)).to_be_visible()
            print("check 4 ok: the business profile displays its update")
        except Exception:
            print("FAILED at", page.url)
            print(await page.locator("body").aria_snapshot())
            raise
        finally:
            await browser.close()


asyncio.run(main())