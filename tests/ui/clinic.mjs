// A small made-up clinic page for the screen tests. The element boxes match tests/fixtures/events.json.
export const clinic = `<!doctype html><html><head><title>Asha Community Clinic</title><style>
body{margin:0;height:1100px;position:relative;font:18px/1.4 Georgia,serif;background:#fff;color:#24323a}
body *{position:absolute;margin:0;box-sizing:border-box}
header{left:0;top:0;width:100%;height:216px;background:#e4eef0}h1{left:400px;top:52px;font-size:46px}header p{left:400px;top:120px;font-size:21px;width:640px}
.hours,.note{left:40px;width:300px;height:24px;color:#aab4b8}.hours{top:230px}.note{top:400px}
#phone{left:40px;top:300px;width:280px;height:36px;border:1px solid #66757c}
form{inset:0;pointer-events:none}button{left:40px;top:350px;width:44px;height:36px;border:0;background:#1d5f73}
h4{left:40px;top:450px;width:500px;font-size:20px}main p{left:40px;top:496px;width:640px}
aside{left:700px;top:240px;width:520px;height:300px;background:#f3efe4;padding:24px}aside b{font-size:24px}aside span{top:70px;left:24px;right:24px}
video{left:40px;top:600px;width:480px;height:270px;background:#33434a}footer{left:0;top:920px;width:100%;height:180px;background:#24323a}footer a{color:#fff;left:40px;top:40px}footer a+a{left:200px}
</style></head><body><header><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 180'%3E%3Cpath fill='%23b9d4dc' d='M0 0h320v180H0z'/%3E%3Cpath fill='%23b0583f' d='M90 50h180v100H90z'/%3E%3Cpath fill='%23f4ead2' d='M160 90h40v60h-40z'/%3E%3Cpath fill='%238a9a90' d='M0 150h320v30H0z'/%3E%3Cpath fill='%23e7e2d4' d='M20 162l140-14v14z'/%3E%3C/svg%3E" style="left:40px;top:24px;width:320px;height:180px"><h1>Asha Community Clinic</h1><p>Care for families, close to home. Walk in or book a visit by phone.</p></header>
<p class="hours">Open Monday to Saturday, 9 to 6</p><form><input id="phone" placeholder="Phone"><button><svg viewBox="0 0 24 24" width="24" height="24" style="left:10px;top:6px" fill="none" stroke="#fff" stroke-width="2"><path d="M4 6h16v14H4zM4 11h16M8 3v5M16 3v5"/></svg></button></form>
<p class="note">Closed on public holidays</p><main><h4>Services</h4><p>General medicine, child health, vaccination, eye checks and a small pharmacy.</p></main>
<aside><b>Camp this Sunday</b><span>Free eye check for people over 60. Bring an old prescription if you have one.</span></aside><video></video><footer><a href="#">Contact</a><a href="#"></a></footer></body></html>`;
// What each kept fix changes on the copy, by fix id.
export const repairs = {
  1: d => { d.documentElement.lang = "en"; }, 2: d => { d.querySelector("img").alt = "Front door of the clinic with a ramp"; },
  3: d => { d.querySelector(".hours").style.color = "#4d5a60"; }, 4: d => { d.querySelector("#phone").setAttribute("aria-label", "Phone number"); },
  7: d => { d.querySelector("button").setAttribute("aria-label", "Book a visit"); },
  8: d => { d.querySelector("h4").outerHTML = '<h2 style="left:40px;top:450px;width:500px;font-size:20px">Services</h2>'; }, 9: d => { d.querySelector(".note").style.color = "#4d5a60"; },
};
