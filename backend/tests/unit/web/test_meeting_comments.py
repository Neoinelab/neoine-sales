from app.domain.auth.principal import Role
from tests.fakes.use_cases import FakeUseCases
from tests.unit.web.partner_meeting_http import URL, clients, post_one, problem, seed_partners


async def test_comments_are_scoped_to_the_activity_and_ordered_for_readers() -> None:
    use_cases = FakeUseCases()
    await seed_partners(use_cases)
    async with clients(use_cases, {"kim": Role.SALES, "lee": Role.SALES, "viewer": Role.USER}) as c:
        meeting = await post_one(c["kim"])
        other = await post_one(c["kim"], content="다른 활동")
        url = f"{URL}/{meeting['id']}/comments"
        first = await c["lee"].post(url, json={"content": "  먼저 작성\n둘째 줄  "})
        second = await c["kim"].post(url, json={"content": "나중에 작성"})
        assert first.status_code == second.status_code == 201

        response = await c["viewer"].get(URL)
        assert response.status_code == 200
        activity = {row["id"]: row for row in response.json()["items"]}
        assert activity[other["id"]]["comments"] == []
        assert activity[meeting["id"]]["comments"] == [
            {**first.json(), "unread": False},
            {**second.json(), "unread": False},
        ]
        owner_activity = {row["id"]: row for row in (await c["kim"].get(URL)).json()["items"]}
        assert owner_activity[meeting["id"]]["comments"] == [
            {**first.json(), "unread": True},
            {**second.json(), "unread": False},
        ]
        assert first.json()["content"] == "먼저 작성\n둘째 줄"
        assert first.json()["author"]["id"] != meeting["author"]["id"]
        assert first.json()["created_at"]


async def test_mark_read_only_changes_the_signed_in_reader_and_their_header_count() -> None:
    use_cases = FakeUseCases()
    await seed_partners(use_cases)
    async with clients(use_cases, {"kim": Role.SALES, "lee": Role.SALES, "viewer": Role.USER}) as c:
        meeting = await post_one(c["kim"])
        other = await post_one(c["lee"], content="다른 활동")
        url = f"{URL}/{meeting['id']}/comments"
        comment = (await c["lee"].post(url, json={"content": "확인할 댓글"})).json()
        await c["viewer"].post(f"{URL}/{other['id']}/comments", json={"content": "다른 활동 댓글"})
        counts = "/api/v1/comment-unread-counts"
        assert (await c["viewer"].get(counts)).json()["meeting_comments"] == 0
        assert (await c["kim"].get(counts)).json()["meeting_comments"] == 1
        assert (await c["kim"].get(counts)).json()["meeting_target"] == {
            "meeting_id": meeting["id"],
            "comment_id": comment["id"],
        }
        await c["kim"].get(URL)
        assert (await c["kim"].get(counts)).json()["meeting_comments"] == 1

        read_url = f"{url}/{comment['id']}/read"
        problem(
            await c["viewer"].post(f"{URL}/{other['id']}/comments/{comment['id']}/read"),
            404,
            "not-found",
        )
        assert (await c["viewer"].post(read_url)).status_code == 204
        assert (await c["kim"].get(counts)).json()["meeting_comments"] == 1
        assert (await c["kim"].post(read_url)).status_code == 204
        assert (await c["kim"].post(read_url)).status_code == 204
        assert (await c["kim"].get(counts)).json()["meeting_comments"] == 0
        assert (await c["kim"].get(counts)).json()["meeting_target"] is None
        assert (await c["lee"].get(counts)).json()["meeting_comments"] == 1
        activity = (await c["viewer"].get(URL, params={"meeting_id": meeting["id"]})).json()
        assert [row["id"] for row in activity["items"]] == [meeting["id"]]
        assert activity["items"][0]["comments"][0]["unread"] is False


async def test_only_comment_author_or_admin_can_delete_and_the_route_is_activity_scoped() -> None:
    use_cases = FakeUseCases()
    await seed_partners(use_cases)
    async with clients(use_cases, {"kim": Role.SALES, "lee": Role.USER, "root": Role.ADMIN}) as c:
        meeting = await post_one(c["kim"])
        other = await post_one(c["kim"], content="다른 활동")
        url = f"{URL}/{meeting['id']}/comments"
        first = (await c["lee"].post(url, json={"content": "작성자가 지울 댓글"})).json()["id"]
        second = (await c["lee"].post(url, json={"content": "관리자가 지울 댓글"})).json()["id"]
        problem(await c["kim"].delete(f"{url}/{first}"), 403, "forbidden")
        problem(await c["root"].delete(f"{URL}/{other['id']}/comments/{first}"), 404, "not-found")
        assert (await c["lee"].delete(f"{url}/{first}")).status_code == 204
        assert (await c["root"].delete(f"{url}/{second}")).status_code == 204

        response = await c["kim"].get(URL)
        assert all(not row["comments"] for row in response.json()["items"])


async def test_comment_creation_requires_login_a_body_and_an_existing_activity() -> None:
    use_cases = FakeUseCases()
    await seed_partners(use_cases)
    async with clients(use_cases, {"kim": Role.SALES, "viewer": Role.USER, "anon": Role.USER}) as c:
        meeting = await post_one(c["kim"])
        url = f"{URL}/{meeting['id']}/comments"
        problem(await c["anon"].post(url, json={"content": "미인증"}), 401, "unauthenticated")
        problem(
            await c["viewer"].post(url, json={"content": "댓글"}, headers={"X-Requested-With": ""}),
            403,
            "csrf",
        )
        assert (await c["kim"].post(url, json={"content": " \n "})).status_code == 422
        problem(
            await c["kim"].post(f"{URL}/999999/comments", json={"content": "없음"}),
            404,
            "not-found",
        )

        response = await c["kim"].get(URL)
        assert response.json()["items"][0]["comments"] == []
        created = await c["viewer"].post(url, json={"content": "조회 계정 댓글"})
        assert created.status_code == 201
