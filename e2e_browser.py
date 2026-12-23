"""Browser smoke test. Start the app on :3000 first. pip install playwright && playwright install chromium"""
import sys, time
from playwright.sync_api import sync_playwright
errors=[]; ok=[]
def check(name, fn):
    try: fn(); ok.append(name); print("PASS", name)
    except Exception as e: print("FAIL", name, str(e).split("\n")[0]); page.screenshot(path=f"fail_{len(errors)}.png"); errors.append(name); page.keyboard.press("Escape")
with sync_playwright() as p:
    b=p.chromium.launch(); page=b.new_page(viewport={"width":1360,"height":900}, timezone_id="Asia/Karachi")
    page.set_default_timeout(8000)
    page.on("pageerror", lambda e: errors.append("pageerror "+str(e)))
    page.on("console", lambda m: m.type=="error" and "401" not in m.text and print("CONSOLE",m.text))
    btn=lambda n,**k: page.get_by_role("button",name=n,**k).first
    see=lambda t: page.get_by_text(t).first.wait_for()
    dlg=lambda: page.get_by_role("dialog")
    nav=lambda n: page.locator("aside").get_by_role("link",name=n).click()
    page.goto("http://localhost:3000")
    def reg():
        btn("New here? Create an account").click()
        page.get_by_label("Name").fill("Sam Rivera"); page.get_by_label("Email").fill(f"sam{int(time.time())}@example.com")
        page.get_by_label("Password (8+ characters)").fill("password123"); btn("Create account").click(); see("Daily briefing")
    check("register", reg)
    def demo(): btn("Load labelled demo data").click(); see("[Demo] Design review"); page.screenshot(path="home.png", full_page=True)
    check("demo data", demo)
    def chat():
        page.get_by_label("Ask LifePilot").fill("Remind me tomorrow at 8 AM to stretch"); btn("Send").click()
        page.get_by_text('Reminder “stretch” set for').first.wait_for(); page.wait_for_timeout(1500); assert page.get_by_text('Reminder “stretch” set for').count()==1
    check("chat on home", chat)
    def assistant():
        nav("Assistant"); page.wait_for_url("**/assistant"); see("Every action is shown"); page.get_by_label("Ask LifePilot").fill("Organize my day"); btn("Send").click()
        btn("Approve",exact=True).click(); see("done"); page.screenshot(path="assistant.png")
    check("assistant approve", assistant)
    def edit_action():
        page.get_by_label("Ask LifePilot").fill("Create an automation for my daily routine"); btn("Send").click()
        btn("Edit",exact=True).click(); dlg().get_by_label("name").fill("Morning routine"); dlg().get_by_role("button",name="Save changes").click(); see("Morning routine")
        btn("Approve",exact=True).click(); see("is active")
    check("assistant edit+approve", edit_action)
    def attach():
        page.locator('input[type=file]').set_input_files({"name":"n.txt","mimeType":"text/plain","buffer":b"hello"}); see("n.txt")
    check("attachment", attach)
    def cal():
        nav("Calendar"); see("[Demo] Design review")
        btn("New event").click(); dlg().get_by_label("Title").fill("Dentist"); dlg().get_by_role("button",name="Save").click(); see("Dentist")
        ev=page.locator("button[draggable=true]",has_text="Dentist").first; before=ev.get_attribute("title")
        col=ev.locator("..")
        ev.drag_to(col, target_position={"x":20,"y":48*16+5}); page.wait_for_function("t=>{const b=[...document.querySelectorAll('button[draggable]')].find(x=>x.title.startsWith('Dentist'));return b&&b.title!==t}", arg=before)
        page.screenshot(path="calendar.png")
        btn("month",exact=True) if False else page.get_by_role("tab",name="month").click(); see("Dentist"); page.get_by_role("tab",name="day").click()
    check("calendar create/drag/views", cal)
    def resolve():
        page.get_by_role("tab",name="week").click(); page.locator("button[draggable=true]",has_text="Mentor").first.click()
        dlg().get_by_role("button",name="Resolve conflict").click(); see("Moved to the next free slot")
    check("conflict resolve", resolve)
    def tasks():
        nav("Tasks & Goals"); btn("Task",exact=True).click(); dlg().get_by_label("Title").fill("Ship it")
        dlg().get_by_label("New subtask").fill("tests"); dlg().get_by_role("button",name="Add").click(); dlg().get_by_role("button",name="Save").click(); see("0/1 subtasks")
        page.locator("article",has_text="Ship it").drag_to(page.get_by_role("region",name="Done")); page.get_by_role("region",name="Done").get_by_text("Ship it").wait_for()
        page.screenshot(path="tasks.png")
        for t in ["list","calendar","goals"]: page.get_by_role("tab",name=t).click()
        see("[Demo] Ship portfolio project")
    check("tasks board/drag/tabs", tasks)
    def autos():
        nav("Automations"); page.get_by_label("Describe an automation").fill("Every weekday at 9 am send my briefing"); btn("Draft workflow").click()
        dlg().get_by_role("button",name="+ Condition").click(); dlg().get_by_role("button",name="Save and activate").click(); see("Every weekday") if False else page.wait_for_timeout(800)
        btn("Run now").click(); page.locator("summary").first.wait_for(); page.locator("summary").first.click(); btn("Pause").click(); see("Paused"); page.screenshot(path="automations.png",full_page=True)
    check("automations", autos)
    def calls():
        nav("Calls & Voice"); page.get_by_label("Allow LifePilot to call me").check(); see("Preferences saved")
        page.get_by_label("Purpose").fill("Wake up"); page.get_by_label("When").fill("2027-01-05T07:00"); btn("Schedule call").click(); btn("Yes, continue").click(); see("Call scheduled")
        page.get_by_label("Type to voice assistant").fill("Find free time tomorrow"); btn("Send",exact=True).click(); see("LifePilot: Free")
        page.screenshot(path="calls.png",full_page=True)
    check("calls", calls)
    def mem():
        nav("Life Memory"); btn("Add memory").click(); dlg().get_by_label("What should I remember?").fill("Ana is my mentor"); dlg().get_by_role("button",name="Save").click()
        page.get_by_label("Search memory").fill("mentor"); see("Ana is my mentor")
    check("memory", mem)
    def integ():
        nav("Integrations"); btn("Gmail").click(); see("Not built yet"); btn("Close").click()
        with page.expect_download(): page.get_by_role("link",name="Export .ics").click()
    check("integrations", integ)
    def sett():
        nav("Settings"); page.get_by_label("Name").fill("Sam R"); btn("Save settings").click(); see("Settings saved")
        with page.expect_download(): page.get_by_role("link",name="Export my data").click()
        page.screenshot(path="settings.png",full_page=True)
    check("settings", sett)
    def live():
        nav("Command Center"); page.evaluate("""async()=>{await fetch('/api/reminders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Live ping',due:new Date().toISOString()})})}""")
        page.get_by_text("Live ping").first.wait_for(); btn("Notifications",exact=False).click(); page.wait_for_timeout(5000); see("Live ping")
    check("worker + live notification", live)
    def keys():
        page.locator("h1").click(); page.keyboard.press("g"); page.keyboard.press("t"); page.wait_for_url("**/tasks")
        page.keyboard.press("Control+k"); dlg().get_by_label("Search").fill("Dentist"); dlg().get_by_text("Event").first.wait_for(); page.keyboard.press("Escape")
        btn("Toggle light or dark theme").click(); page.screenshot(path="light.png")
    check("shortcuts/search/theme", keys)
    def mobile():
        page.set_viewport_size({"width":390,"height":844})
        for path in ["","assistant","calendar","tasks","automations","calls","memory","integrations","settings"]:
            page.goto("http://localhost:3000/"+path); page.wait_for_load_state("networkidle")
            w=page.evaluate("document.documentElement.scrollWidth"); assert w<=391, (path,w)
        page.goto("http://localhost:3000/"); see("Daily briefing"); page.screenshot(path="mobile.png")
        btn("More").click(); dlg().get_by_role("link",name="Settings").click(); page.wait_for_url("**/settings")
    check("mobile layout/nav", mobile)
    def out():
        btn("Sign out",exact=False).click(); see("Welcome back")
    check("sign out", out)
    b.close()
print(len(ok),"passed; failures:",errors)
sys.exit(1 if errors else 0)
