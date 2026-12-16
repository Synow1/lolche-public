  // 실전 연구실. 랭크 표본은 이 탭에서만 불러오고 판정은 게임 종료 보드 기준으로 한다.
  var practiceLab = (function () {
    const out = document.getElementById("lab-out"), navBar = document.getElementById("lab-nav");
    const modes = { fit:"템 궁합", explore:"탐색", ladder:"사다리", roll:"리롤", tips:"팁" };
    let mode = "fit", last = "", pending, data, load, generation = 0;
    const itemGroups = ["유물", "찬란한", "조합템", "상징", "재료", "기타"];
    function add(parent, tag, cls, label) {
      const node = el(tag, cls, label);
      parent.appendChild(node);
      return node;
    }
    const line = parent => add(parent, "div", "lab-line");
    const note = (parent, text) => add(parent, "p", "lab-note", text);
    function button(parent, text, fn, cls) {
      const b = add(parent, "button", cls, text);
      b.type = "button";
      b.addEventListener("click", fn);
      return b;
    }
    function select(parent, label, options, value, change) {
      const s = add(parent, "select");
      s.setAttribute("aria-label", label);
      options.forEach(x => s.add(Array.isArray(x) ? new Option(x[1],x[0]) : new Option(x,x)));
      s.value = String(value);
      s.onchange = () => change(s.value);
      return s;
    }
    function check(parent, text, value, change) {
      const label = add(parent, "label"), input = add(label, "input");
      input.type = "checkbox"; input.checked = value;
      input.onchange = () => change(input.checked);
      label.append(" " + text);
    }
    function query(parent, hint, fn) {
      const q = add(parent,"input");
      q.type = "search"; q.placeholder = hint; q.setAttribute("aria-label",hint);
      q.oninput = () => fn(q.value.trim());
      return q;
    }
    function picture(parent, name, kind) {
      const entry = (kind === "unit" ? IDX.units : kind === "item" ? IDX.items : IDX.traits)[name];
      const src = typeof entry === "string" ? entry : entry && entry.icon;
      if (src) parent.prepend(img(src, ""));
      return !!src;
    }
    function chip(parent, name, kind, fn, active, iconOnly) {
      const b = button(parent, iconOnly ? "" : name, fn, "lab-icon" + (active ? " lab-picked" : ""));
      b.title = name; b.setAttribute("aria-label", name);
      if (!picture(b, name, kind) && iconOnly) { b.textContent = name; b.classList.add("lab-noicon"); }
      return b;
    }
    function switchTo(next, kind, name) {
      mode = next; pending = name ? {kind,name} : null;
      if (current === "lab") show();
      else goTab("lab");
      window.scrollTo(0,0);
    }
    function link(label, kind, name) {
      return shAction(label, () => switchTo("fit",kind,name));
    }
    document.querySelectorAll("[data-lab]").forEach(b => b.onclick = () => switchTo(b.dataset.lab));
    function show() {
      if (last === mode && !pending && out.childElementCount) return;
      last = "";
      const stamp = ++generation;
      navBar.replaceChildren();
      Object.keys(modes).forEach(k => button(navBar, modes[k], () => switchTo(k), k === mode ? "on" : ""));
      out.textContent = "자료를 불러오고 있어요";
      async function ready() {
        for (let i=0; i<100 && (!DB || !IDX); i++) await new Promise(done => setTimeout(done,100));
        if (!DB || !IDX) throw Error("db");
        if (mode === "fit" || mode === "explore") await loadBoards();
        else await s19Load();
        if (stamp !== generation) return;
        out.replaceChildren();
        ({fit, explore, ladder, roll, tips})[mode]();
        last = mode; pending = null;
      }
      ready().catch(err => {
        if (stamp !== generation) return;
        last = ""; load = null; out.textContent = "자료를 불러오지 못했어요. ";
        button(out,"다시 시도",show);
        console.warn("연구실",err);
      });
    }
    function loadBoards() {
      if (!load) load = fetch("lab.json").then(r => r.json()).then(d => {
        if (d.patch !== DB.patch) throw Error("patch");
        data = d; d.raw = atob(d.boards); delete d.boards;
        d.count = 0; d.fit = new Map(); d.base = new Map();
        scan((p,lv,team) => {
          d.count++;
          // 같은 유닛·성급의 중복 착용은 한 보드에 한 번만 집계한다.
          const seen = new Set();
          for (const u of team.sort((a,b)=>b.star-a.star)) {
            const key = u.id * 10 + u.star;
            if (!seen.has(key)) { tally(d.base,key,p); seen.add(key); }
            for (const item of u.items) {
              const pair = u.id * 256 + item + 10000;
              if (seen.has(pair)) continue;
              seen.add(pair); tally(d.fit,key * 256 + item,p);
            }
          }
        });
      });
      return load;
    }
    // build_lab.py의 가변 길이 레코드. 순위, 레벨, 유닛 수, [유닛, 별, 장비 수, 장비...], 활성 특성 수, 특성...
    function scan(visit) {
      const raw = data.raw;
      let i = 0;
      const read = () => raw.charCodeAt(i++);
      while (i < raw.length) {
        const p=read(), lv=read(), count=read(), team=[], traits=[];
        for (let k=0;k<count;k++) {
          const id=read(), star=read(), n=read(), items=[];
          for (let j=0;j<n;j++) items.push(read());
          team.push({id,star,items});
        }
        for (let n=read();n>0;n--) traits.push(read());
        visit(p,lv,team,traits);
      }
    }
    function tally(map,key,p) {
      if (!map.has(key)) map.set(key,{n:0,sum:0,top:0,win:0});
      const a = map.get(key);
      a.n++; a.sum+=p; a.top+=+(p<=4); a.win+=+(p===1);
    }
    const percent = (x,n) => (100*x/n).toFixed(1).replace(/\.0$/,"") + "%";
    function kpis(parent,a) {
      const row = add(parent,"div","lab-kpis");
      [["보드",a.n.toLocaleString()],["평균 등수",fmt(a.sum/a.n)],["순방",percent(a.top,a.n)],["승률",percent(a.win,a.n)]].forEach(([k,v])=>add(add(row,"div",null,k),"b",null,v));
    }
    function source(parent) {
      const src = data.src && data.src !== data.patch ? data.src+" (새 패치 판이 모일 때까지 지난 패치 기준)" : data.patch;
      note(parent, src+" · 롤체지지에서 수집한 랭크 최종 보드 "+data.count.toLocaleString()+"개 · 티어 혼합 · 최근 최대 1만 경기");
    }
    function rankings(parent,rows,kind,onClick,delta) {
      const head=add(parent,"div","lab-row");
      ["이름 · 보드 수","평균",delta ? "차이" : "비중","순방","승률"].forEach(x=>add(head,"small",null,x));
      let until = 0;
      function page() {
        rows.slice(until,until+30).forEach(r=>{
          const row=button(parent,"",()=>onClick(r.name),"lab-row");
          const title=add(row,"span"), name=add(title,"span",null,r.name);
          if (kind) picture(title,r.name,kind);
          name.append(el("br"),el("small",null,r.n.toLocaleString()+"개"+(r.n<30?" · 적음":"")));
          add(row,"b",null,fmt(r.sum/r.n));
          add(row,"span",r.delta<0?"lab-up":r.delta>0?"lab-down":"",delta ? (r.delta==null?"–":(r.delta>0?"+":"")+fmt(r.delta)) : r.share);
          add(row,"span",null,percent(r.top,r.n)); add(row,"span",null,percent(r.win,r.n));
        });
        until+=30;
        if (until<rows.length) { const more=button(parent,"더 보기",()=>{more.remove();page();}); }
      }
      page();
    }
    let selected = {kind:"item", name:"도박꾼의 칼날"};
    function fit() {
      if (pending) selected = pending;
      let group = selected.kind==="unit" ? "전체" : DB.info.i[selected.name]?.g || "유물";
      let min=30, order="궁합순", star=0;
      const settings=OVERLAY?add(out,"details","lab-settings"):out;
      const caption=OVERLAY?add(settings,"summary"):null;
      const controls=line(settings), filters=line(settings), chooser=add(settings,"details","lab-chooser"), summary=add(chooser,"summary");
      const tools=line(settings);
      const grid=add(chooser,"div","lab-grid"), results=add(out,"div");
      const text=query(controls,"이름으로 검색",()=>{chooser.open=true;renderGrid();});
      select(controls,"보기", [["item","아이템 기준"],["unit","챔피언 기준"]],selected.kind,k=>{
        selected={kind:k,name:k==="unit"?"잭스":"도박꾼의 칼날"};group=k==="unit"?"전체":"유물";text.value="";renderGrid();render();
      });
      function renderGrid() {
        filters.replaceChildren(); grid.replaceChildren();
        const byUnit=selected.kind==="unit";
        const groups=byUnit ? ["전체",...itemGroups] : itemGroups;
        if(byUnit) note(filters,"착용 아이템");
        groups.forEach(g=>button(filters,g,()=>{
          group=g;
          if(!byUnit){
            chooser.open=true; text.value="";
            if(DB.info.i[selected.name].g!==g) selected.name=Object.keys(DB.info.i).find(n=>DB.info.i[n].g===g && IDX.items[n]) || Object.keys(DB.info.i).find(n=>DB.info.i[n].g===g);
          }
          renderGrid();render();
        },g===group?"on":""));
        const q=text.value.trim();
        summary.textContent=byUnit?"챔피언 선택":"아이템 선택 · "+group;
        const names=byUnit ? Object.keys(DB.units) : Object.keys(DB.info.i).filter(n=>q||DB.info.i[n].g===group);
        names.filter(n=>!q||matches(n,q)).forEach(n=>chip(grid,n,selected.kind,()=>{
          selected.name=n;
          if(!byUnit) group=DB.info.i[n].g;
          text.value="";chooser.open=false;if(OVERLAY)settings.open=false;renderGrid();render();window.scrollTo(0,0);
        },selected.name===n,true));
        if(!grid.childElementCount) note(grid,"검색 결과가 없어요");
      }
      function render() {
        const byUnit=selected.kind==="unit", kind=byUnit?"item":"unit";
        results.replaceChildren();
        const title=line(results);
        chip(title,selected.name,selected.kind,()=>openSheet(byUnit?"u":"i",selected.name),true);
        button(title,"조건 분석 ›",()=>switchTo("explore",selected.kind,selected.name));
        tools.replaceChildren();
        if (caption) caption.textContent="선택·필터 · "+group+" · "+order+" · "+min+"개↑"+(star?" · "+star+"성":"");
        select(tools,"정렬",["궁합순","평균 등수순","순방률순","승률순","표본순"],order,v=>{order=v;render();});
        select(tools,"최소 표본",[1,10,30,100,300].map(n=>[n,n+"개 이상"]),min,v=>{min=+v;render();});
        select(tools,"성급",[[0,"모든 성급"],[1,"1성"],[2,"2성"],[3,"3성"],[4,"4성"]],star,v=>{star=+v;render();});
        const map=new Map();
        data.fit.forEach((r,pair)=>{
          const item=pair%256, key=(pair-item)/256, u=data.units[Math.floor(key/10)], it=data.items[item];
          if ((star && key%10!==star) || (byUnit ? u!==selected.name || group!=="전체" && DB.info.i[it].g!==group : it!==selected.name)) return;
          const name=byUnit?it:u, base=data.base.get(key);
          if (!map.has(name)) map.set(name,{name,n:0,sum:0,win:0,top:0,expected:0});
          const a=map.get(name);
          for(const k of ["n","sum","win","top"]) a[k]+=r[k];
          a.expected+=r.n*base.sum/base.n;
        });
        const all=[...map.values()];
        all.forEach(r=>r.delta=(r.sum-r.expected)/r.n);
        const rows=all.filter(r=>r.n>=min);
        const score=r=>({"궁합순":r.delta*r.n/(r.n+50),"평균 등수순":r.sum/r.n,"순방률순":-r.top/r.n,"승률순":-r.win/r.n,"표본순":-r.n})[order];
        rows.sort((a,b)=>score(a)-score(b)||b.n-a.n);
        const help=add(results,"details","lab-help");
        add(help,"summary",null,(data.src||data.patch)+" · 차이가 음수면 평균보다 좋은 성적");
        source(help);
        note(help,"같은 챔피언·성급의 전체 평균과 비교해요. 성급별 차이를 착용 보드 수로 가중 평균해요. 중복은 가장 높은 성급의 착용자만 세요. 궁합순은 차이에 표본 수 / (표본 수 + 50)을 곱해 정렬해요. 장착 시점과 덱 영향도 있어요.");
        if(rows.length) {
          rankings(results,rows,kind,n=>openSheet(byUnit?"i":"u",n),true);
          if (OVERLAY) results.appendChild(help);
        } else if(all.length) button(results,"표본이 적어요 · 1개부터 보기",()=>{min=1;render();});
        else note(results,"이 조건의 착용 기록이 없어요. 소모품은 최종 보드에 남지 않아요.");
      }
      renderGrid(); render();
    }

    function explore() {
      const key="lolche-lab-query-"+data.patch;
      let rules=pending?[{kind:pending.kind,name:pending.name,op:"포함"}]:[], level=0, star=0, linked=false;
      let dimension="챔피언", min=30, order="표본순";
      const editor=add(out,"div","lab-box"), conditions=add(editor,"div","lab-strip"), inputs=line(editor);
      let op="포함";
      select(inputs,"조건",["포함","제외","OR"],op,v=>op=v);
      const q=query(inputs,"챔피언·아이템·시너지 추가",find);
      const found=add(editor,"div","lab-strip"), opts=line(editor);
      const lv=select(opts,"종료 레벨",[[0,"전 레벨"],...[4,5,6,7,8,9,10].map(x=>[x,x+"렙"])],level,v=>level=+v);
      const stars=select(opts,"챔피언 성급",[[0,"모든 성급"],[1,"1성"],[2,"2성"],[3,"3성"],[4,"4성"]],star,v=>star=+v);
      check(opts,"첫 포함 챔피언이 착용",linked,v=>linked=v);
      note(editor,"포함은 모두, OR은 하나 이상을 충족해야 해요. 성급은 챔피언 조건에 적용돼요. 시너지는 활성 기준이에요.");
      const actions=line(editor), results=add(out,"div");
      function draw() {
        conditions.replaceChildren();
        rules.forEach((r,i)=>button(conditions,r.op+" · "+r.name+" ×",()=>{rules.splice(i,1);draw();}));
      }
      function find(text) {
        found.replaceChildren();
        if (!text) return;
        for(const kind of ["unit","item","trait"]) {
          data[kind+"s"].filter(n=>matches(n,text)).slice(0,6).forEach(name=>chip(found,name,kind,()=>{
            rules=rules.filter(r=>r.name!==name||r.kind!==kind);
            rules.push({name,kind,op}); q.value="";found.replaceChildren();draw();
          }));
        }
        if(!found.childElementCount) note(found,"일치하는 조건이 없어요");
      }
      function restore(a) {
        rules=a.rules;level=a.level;star=a.star;linked=a.linked;
        lv.value=level;stars.value=star;opts.querySelector("input").checked=linked;
        q.value="";found.replaceChildren();draw();run();
      }
      button(actions,"분석하기",run,"lab-main");
      button(actions,"초기화",()=>restore({rules:[],level:0,star:0,linked:false}));
      button(actions,"저장",()=>{
        try { localStorage.setItem(key,JSON.stringify({rules,level,star,linked}));toast("조건을 이 기기에 저장했어요"); }
        catch(e){toast("저장할 수 없어요");}
      });
      button(actions,"불러오기",()=>{
        try { const a=JSON.parse(localStorage.getItem(key)); if(a) restore(a);else toast("이번 패치에 저장한 조건이 없어요"); }
        catch(e){toast("저장한 조건을 읽지 못했어요");}
      });
      function run() {
        results.replaceChildren();
        const filters=rules.map(r=>({...r,id:data[r.kind+"s"].indexOf(r.name)}));
        const who=filters.find(r=>r.kind==="unit" && r.op==="포함");
        if ((linked && (!who||!filters.some(r=>r.kind==="item"))) || (star&&!filters.some(r=>r.kind==="unit"))) {
          note(results,"성급은 챔피언을, 착용 조건은 포함 챔피언과 아이템을 먼저 추가해 주세요");return;
        }
        const maps=[new Map(),new Map(),new Map(),new Map()], total=new Map();
        const hasOr=filters.some(r=>r.op==="OR");
        scan((place,l,team,traits)=>{
          if(level && l!==level)return;
          let any=!hasOr;
          for(const r of filters){
            const hit=r.kind==="trait"?traits.includes(r.id):team.some(u=>r.kind==="unit"?
              u.id===r.id && (!star||u.star===star):
              (!linked || u.id===who.id && (!star||u.star===star)) && u.items.includes(r.id));
            if (r.op==="OR") any=any||hit;
            else if(hit!==(r.op==="포함"))return;
          }
          if(!any)return;
          tally(total,0,place);
          const units=new Set(), items=new Set(), builds=new Set();
          team.forEach(u=>{
            units.add(u.id);
            u.items.forEach(i=>items.add(i));
            if(u.items.length>=2 && (!who || u.id===who.id && (!star||u.star===star)))
              builds.add(data.units[u.id]+" · "+u.items.slice().sort((a,b)=>a-b).map(i=>data.items[i]).join(" + "));
          });
          [units,items,traits,builds].forEach((set,i)=>set.forEach(k=>tally(maps[i],k,place)));
        });
        source(results);
        const description=note(results,"분석 결과 · "+(rules.map(r=>r.op+" "+r.name).concat(level?[level+"렙"]:[],star?[star+"성"]:[],linked?["직접 착용"]:[]).join(" · ")||"전체"));
        if(!total.size){note(results,"일치하는 보드가 없어요. 조건을 줄여 보세요");return;}
        const a=total.get(0);kpis(results,a);
        const caption=description.textContent;
        button(results,"결과 복사",()=>{
          const summary=[(data.src||data.patch)+" 롤체 노트 · 랭크 최종 보드",caption,a.n+"개 · 평균 "+fmt(a.sum/a.n)+" · 순방 "+percent(a.top,a.n)+" · 승률 "+percent(a.win,a.n)].join("\n");
          copyText(summary).then(()=>toast("분석 결과를 복사했어요")).catch(()=>toast("길게 눌러 복사해 주세요",summary));
        });
        const tools=line(results), list=add(results,"div");
        const dims=["챔피언","아이템","시너지","장비 조합"];
        select(tools,"분석 대상",dims,dimension,v=>{dimension=v;display();});
        select(tools,"최소 표본",[1,10,30,100,300].map(n=>[n,n+"개 이상"]),min,v=>{min=+v;display();});
        select(tools,"정렬",["표본순","평균 등수순","순방률순","승률순"],order,v=>{order=v;display();});
        function display(){
          list.replaceChildren();
          const i=dims.indexOf(dimension), kind=["unit","item","trait",null][i];
          const rows=[];
          maps[i].forEach((r,id)=>{if(r.n>=min)rows.push({...r,name:kind?data[kind+"s"][id]:id,share:percent(r.n,a.n)});});
          const score=r=>order==="표본순"?-r.n:order==="평균 등수순"?r.sum/r.n:order==="순방률순"?-r.top/r.n:-r.win/r.n;
          rows.sort((x,y)=>score(x)-score(y));
          if(!rows.length)note(list,"표본 기준을 낮추거나 다른 항목을 선택해 주세요");
          else {
            if(!kind)note(list,(who?who.name:"각 챔피언")+"의 장비 2개 이상 조합이에요");
            rankings(list,rows,kind,n=>openSheet(kind?kind[0]:"u",kind?n:n.split(" · ")[0]),false);
          }
        }
        display();
      }
      draw();run();
    }

    // 여러 시작점에서 한 자리씩 교체해 점수를 개선한다. 전수 탐색이 아니므로 최댓값으로 표시하지 않는다.
    function ladder() {
      const units=S19.units, traits=S19.traits.filter(t=>!t.uniq && t.steps.length);
      const pools={"보유":[],"고정":[],"제외":[],"콜라보":[],"상징":[]};
      let size=9, target=9, field="보유", skip=false, tanks=0, carries=0, kda=2;
      const controls=line(out);
      select(controls,"목표",[[9,"스미치 · 9특성"],[13,"사다리 · 13특성"],[14,"사다리 · 14특성"],[0,"최대한 많이"]],target,v=>{
        target=+v;if(target===9 && size<9) levels.value=size=9;invalidate();
      });
      const levels=select(controls,"레벨",[6,7,8,9,10].map(n=>[n,n+"렙"]),size,v=>{size=+v;invalidate();});
      check(controls,"해금 유닛 제외",skip,v=>{skip=v;invalidate();});
      const extra=add(out,"details","lab-box");
      add(extra,"summary",null,"탱커·캐리 수와 K/DA 성급");
      const row=line(extra);
      select(row,"4·5코 탱커",[0,1,2,3].map(n=>[n,"탱커 "+n+"명 이상"]),0,v=>{tanks=+v;invalidate();});
      select(row,"4·5코 캐리",[0,1,2,3].map(n=>[n,"캐리 "+n+"명 이상"]),0,v=>{carries=+v;invalidate();});
      select(row,"K/DA 성급",[1,2,3].map(n=>[n,"K/DA "+n+"성"]),kda,v=>{kda=+v;invalidate();});
      note(extra,"탱커·캐리는 4·5코 중 탱커와 그 외 역할로 나눠요. K/DA 챔피언과 상징 보유자는 선택한 별 수로 계산해요.");
      const picks=add(out,"div"), toolbar=line(out);
      select(toolbar,"선택 유형",Object.keys(pools),field,v=>{field=v;q.value="";gridRender();});
      const q=query(toolbar,"이름으로 추가",gridRender);
      button(toolbar,"빌더 불러오기",()=>{pools.보유=[...new Set(tbUnits)];refresh();});
      const actions=line(out), grid=add(out,"div","lab-grid");
      button(actions,"조합 찾기",solve,"lab-main");
      button(actions,"선택 초기화",()=>{Object.keys(pools).forEach(k=>pools[k]=[]);q.value="";refresh();});
      const output=add(out,"div");out.insertBefore(output,grid);
      note(out,"보유는 교체 가능하고 고정은 반드시 넣어요. 콜라보는 이번 판에 뽑힌 챔피언을 선택하세요. 해금 조건과 상징 장착 가능 여부는 별도로 확인해 주세요.");
      function invalidate(){ output.replaceChildren(); }
      function refresh(){
        invalidate();picks.replaceChildren();
        Object.entries(pools).forEach(([k,list])=>{
          if(!list.length)return;
          const r=line(picks);add(r,"small",null,k);
          list.forEach(n=>button(r,n+" ×",()=>{pools[k]=list.filter(x=>x!==n);refresh();}));
        });
        gridRender();
      }
      function gridRender(){
        grid.replaceChildren();
        const em=field==="상징", names=em?S19.items.filter(x=>x.kind==="emb").map(x=>x.n):units.filter(u=>field!=="콜라보"||u.t.length<3 && u.c<=5).map(u=>u.n);
        names.filter(n=>!q.value||matches(n,q.value)).forEach(n=>chip(grid,n,em?"item":"unit",()=>{
          const a=pools[field];
          if(a.includes(n))a.splice(a.indexOf(n),1);
          else {
            if(field==="상징" && a.length>=3){toast("상징은 3개까지 선택해 주세요");return;}
            if(["제외","고정","보유"].includes(field)) {
              for(const k of ["제외","고정","보유"]) if(k!==field)pools[k]=pools[k].filter(x=>x!==n);
            }
            a.push(n);
          }
          refresh();
        },pools[field].includes(n),true));
      }
      function solve(){
        invalidate();
        if(target===9 && size<9){note(output,"스미치는 9레벨부터 해금할 수 있어요");return;}
        const owned=[...pools.보유,...pools.고정];
        const pool=units.filter(u=>!pools.제외.includes(u.n) && !(target===9 && u.n==="스미치") &&
          !(u.unl && (skip || u.unl.lv>size)) && (size>=7||u.c<5));
        const fixed=pool.filter(u=>pools.고정.includes(u.n));
        if(fixed.length!==pools.고정.length || fixed.length>size || pool.length<size || tanks+carries>size){
          note(output,"고정 챔피언과 레벨·해금·인원 조건을 확인해 주세요");return;
        }
        const tIndex=new Map(traits.map((t,i)=>[t.n,i]));
        const starts=traits.map(t=>t.steps[0].m), init=starts.map(()=>0);
        pools.상징.forEach(n=>{const t=n.replace(/ 상징$/,"");if(tIndex.has(t))init[tIndex.get(t)]+=t==="K/DA"?kda:1;});
        const cards=pool.map(u=>{
          const counts={};traitBonus(u.n,counts);
          u.t.forEach(t=>counts[t]=(counts[t]||0)+(t==="K/DA"?kda:1));
          if(pools.콜라보.includes(u.n))counts.콜라보=1;
          return {n:u.n, cost:u.c, role:[4,5].includes(u.c)?(/Tank/.test(u.role)?1:2):0,
            traits:Object.entries(counts).filter(([t])=>tIndex.has(t)).map(([t,v])=>[tIndex.get(t),v]),
            owned:owned.includes(u.n), lock:!!u.unl};
        });
        const start=cards.filter(c=>pools.고정.includes(c.n));
        function evaluate(team){
          const counts=init.slice();let tank=0,carry=0,kept=0,cost=0,locks=0,akali=0;
          for(const c of team){
            tank+=+(c.role===1);carry+=+(c.role===2);kept+=+c.owned;cost+=c.cost;locks+=+c.lock;
            if(c.n.startsWith("아칼리 ("))akali++;
            for(const [i,v] of c.traits)counts[i]+=v;
          }
          let hits=0,partial=0;
          for(let i=0;i<counts.length;i++)if(counts[i]>=starts[i])hits++;else partial+=counts[i]/starts[i];
          const missing=Math.max(0,tanks-tank)+Math.max(0,carries-carry)+Math.max(0,akali-1);
          const score=(target?Math.min(hits,target):hits)*100+kept*7+hits+partial*.35-locks*(target===9?2:.15)-cost*.02-missing*200;
          return {counts,hits,score,missing,kept,cost};
        }
        const best=new Map();
        // 19.1c의 9·10레벨 정수계획 해도 후보로 쓴다. 필터와 실제 특성 수는 매번 재검사한다.
        function remember(team,state) {
          if(!state.missing) best.set(team.map(c=>c.n).sort().join("|"),{team,...state});
        }
        const shared=["니코","직스","루시안","레오나","멜","알룬"];
        const seeds=[
          shared.concat("케넨","트리스타나","바드"),
          shared.concat("코부코","잭스","갈리오"),
          shared.concat("나서스","트리스타나","바드"),
          shared.concat("잭스","트리스타나","갈리오"),
          ["니코","바루스","올라프","직스","코부코","잭스","스웨인","레오나","알룬","바이"]
        ];
        for(const names of seeds){
          if(names.length!==size || !start.every(c=>names.includes(c.n))) continue;
          const team=cards.filter(c=>names.includes(c.n));
          if(team.length===size) remember(team,evaluate(team));
        }
        let seed=191;
        const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
        for(let attempt=0;attempt<75;attempt++){
          const team=start.slice();
          if(attempt===0)for(const c of cards)if(c.owned && !team.includes(c) && team.length<size)team.push(c);
          while(team.length<size){const c=cards[Math.floor(rand()*cards.length)];if(!team.includes(c))team.push(c);}
          let state=evaluate(team);
          remember(team.slice(),state);
          for(let step=0;step<550 && start.length<size;step++){
            const j=start.length+Math.floor(rand()*(size-start.length)),prev=team[j], next=cards[Math.floor(rand()*cards.length)];
            if(team.includes(next))continue;
            team[j]=next;
            const candidate=evaluate(team);
            if(candidate.score>=state.score || rand()<Math.exp((candidate.score-state.score)/(38*(1-step/550))))state=candidate;
            else team[j]=prev;
          }
          remember(team,state);
        }
        const rows=[...best.values()].sort((a,b)=>b.score-a.score).slice(0,6);
        if(!rows.length){note(output,"조건에 맞는 조합을 찾지 못했어요. 조건을 줄여 보세요");return;}
        add(output,"h3",null,(target && rows[0].hits<target?"목표 미달 · ":"")+"추천 조합 "+rows.length+"개");
        note(output,"비고유 특성 기준 추정치예요. 목표 달성 후 보유 챔피언을 많이 남기는 조합을 우선해요. 모든 조합을 검사한 결과는 아니에요.");
        rows.forEach(r=>{
          const box=add(output,"div","lab-box"), names=r.team.map(c=>c.n);
          add(box,"b",null,r.hits+"특성 · "+size+"명 · 보유 "+r.kept+"명 유지");
          const chips=line(box);
          names.forEach(n=>chip(chips,n,"unit",()=>openSheet("u",n),owned.includes(n)));
          const remove=owned.filter(n=>!names.includes(n)),insert=names.filter(n=>!owned.includes(n));
          if(remove.length)add(box,"p",null,"빼기  "+remove.join(" · "));
          if(insert.length && owned.length)add(box,"p","lab-up","넣기  "+insert.join(" · "));
          note(box,traits.filter((t,i)=>r.counts[i]>=starts[i]).map(t=>t.n).join(" · "));
          const locks=r.team.filter(c=>c.lock);
          if(locks.length)note(box,"해금 필요 · "+locks.map(c=>c.n).join(", "));
          const code=codeOfNames(names);
          if(code)box.appendChild(codeButton(code,"팀 코드 복사",null,codeMiss(names)));
        });
        output.scrollIntoView({block:"start"});window.scrollBy(0,-60);
      }
      refresh();
    }

    function roll() {
      let level=6, gold=50, initial=50, target="잭스", need=3, rolls=0, seconds=0, started=0, shop=[], owned=new Map();
      const unlocks=new Set(), controls=line(out);
      const roster=S19.units;
      const price=u=>Math.min(5,u.c);
      const active=u=>!u.unl || unlocks.has(u.n) && (!u.unl.lv || u.unl.lv<=level);
      const lvl=select(controls,"레벨",odds.map(r=>[r[0],r[0]+"렙"]),level,v=>{level=+v;reset();});
      select(controls,"시작 골드",[30,50,70,100].map(n=>[n,n+"골드"]),initial,v=>{initial=+v;reset();});
      select(controls,"목표 수량",[[3,"2성 목표"],[9,"3성 목표"]],need,v=>{need=+v;reset();});
      const choose=line(out);
      select(choose,"목표 챔피언",roster.map(u=>[u.n,u.c+"코 · "+u.n]),target,v=>{
        target=v;const u=roster.find(x=>x.n===v);
        if(v.startsWith("아칼리 (")) for(const n of unlocks) if(n.startsWith("아칼리 (")) unlocks.delete(n);
        if(u.unl)unlocks.add(v);
        level=Math.max(level,u.unl?.lv||0,odds.find(r=>r[price(u)])?.[0]||3);
        lvl.value=level;reset();
      });
      const unlock=add(out,"details","lab-box");
      add(unlock,"summary",null,"해금 챔피언 설정");
      const choices=line(unlock);
      const board=add(out,"div"), info=note(out,"");
      note(out,"설정을 바꾸면 새로 시작해요. 해금 목표는 자동으로 열려요. 내 구매량과 상점에 나온 장수를 공용 풀에서 빼요. 타인 보유량과 특수 상점 규칙은 반영하지 않아요.");
      function deal(){
        shop=[];
        const weights=odds.find(r=>r[0]===level);
        for(let i=0;i<5;i++){
          let x=Math.random()*100, tier=1;
          while(tier<5 && (x-=weights[tier])>=0)tier++;
          const pool=roster.filter(u=>active(u)&&price(u)===tier);
          const remaining=pool.map(u=>Math.max(0,[0,30,25,18,10,9][tier]-(owned.get(u.n)||0)-shop.filter(s=>s===u).length));
          let roll=Math.random()*remaining.reduce((a,b)=>a+b,0);
          shop.push(pool[remaining.findIndex(w=>(roll-=w)<0)]||null);
        }
      }
      function reset(){
        choices.replaceChildren();
        roster.filter(u=>u.unl).forEach(u=>check(choices,u.n,unlocks.has(u.n),yes=>{
          if(yes){
            if(u.n.startsWith("아칼리 (")) for(const n of unlocks) if(n.startsWith("아칼리 (")) unlocks.delete(n);
            unlocks.add(u.n);
          }else unlocks.delete(u.n);
          reset();
        }));
        rolls=0;owned.clear();started=0;seconds=0;gold=initial;deal();paint();
      }
      function paint(){
        const count=owned.get(target)||0, done=count>=need;
        board.replaceChildren();
        const u=roster.find(x=>x.n===target), weights=odds.find(r=>r[0]===level);
        const ok=active(u)&&weights[price(u)]>0;
        add(board,"h3",null,target+"  "+count+" / "+need+"장 · "+gold+"골드");
        note(board,weights.slice(1).map((w,i)=>(i+1)+"코 "+w+"%").join(" · "));
        const slots=add(board,"div","lab-shop");
        shop.forEach((unit,i)=>{
          const b=button(slots,unit?unit.n:"구매",()=>{
            if(!started)started=Date.now();
            owned.set(unit.n,(owned.get(unit.n)||0)+1);
            gold-=unit.c;shop[i]=null;
            if((owned.get(target)||0)>=need)seconds=(Date.now()-started)/1000;
            paint();
          },unit?.n===target?"lab-hit":"");
          b.disabled=!unit||gold<unit.c||done||!ok;
          if(unit){picture(b,unit.n,"unit");b.append(el("br"),el("small",null,unit.c+"골드"));b.style.setProperty("--price","var(--c"+price(unit)+")");}
        });
        const actions=line(board);
        button(actions,"새로고침 · 2골드",()=>{if(!started)started=Date.now();gold-=2;rolls++;deal();paint();},"lab-main").disabled=done||gold<2||!ok;
        button(actions,"다시 시작",reset);
        const bag=line(board);
        owned.forEach((n,name)=>add(bag,"span",null,name+" "+n+"장"));
        info.textContent=!ok?"목표가 상점에 나오지 않아요. 레벨과 해금 설정을 확인해 주세요":(done?"목표 달성 · "+seconds.toFixed(1)+"초 · ":"")+rolls+"회 리롤 · "+(initial-gold)+"골드 사용"+(!done&&gold<2?" · 새로고침할 골드가 부족해요":"");
      }
      reset();
    }

    function tips(){
      const entries=[
        ["19.1c","버그 수정","찬란한 거인의 결의 · 스테락","거인의 결의 최대 중첩 시 체력 30%가 적용돼요. 스테락의 추가 효과는 4초가 아닌 6초에 걸쳐 감소해요.","12/8 패치 중 업데이트"],
        ["19.1c","버그 수정","비치 팝 · 선체분쇄자","비치 팝 악기 때문에 선체분쇄자가 꺼지던 문제가 해결됐어요.","12/8 패치 중 업데이트"],
        ["19.1c","밸런스","가렌 · 스테락","신스웨이브의 보호막 전환율이 50%에서 40%로, 지속 시간이 6초에서 4초로 줄었어요. 이전 패치와 구분해서 스테락 중첩 성적을 확인하세요.","12/8 패치 중 업데이트"],
        ["19.1c","밸런스","스미치 · 해금 후 화력","범위 피해 오류 수정 이후 범위 피해는 225/350%, 단일 대상 피해는 200/300%로 조정됐어요.","12/7~8 패치 중 업데이트"],
        ["19.1c","운영","바드 리롤 진입","초반 바드와 보석 건틀릿 재료, 마나 아이템이 함께 나오면 7레벨 리롤을 고려해요. 초반 체력 관리가 중요해서 나팔보다 전투 아이템을 먼저 맞추는 방법이 있어요.","커뮤니티 공략 · 롤체갤 4284278·4284531"],
        ["19.1c","운영","키아나 리롤 진입","초반 키아나와 밤의 끝자락 재료가 있거나 케넨 2성·릴리아로 연승을 노릴 수 있을 때 고려해요. 4단계에 키아나와 그라가스 3성을 노려요.","커뮤니티 공략 · 롤체갤 4284278·4284531"],
        ["19.1","상호작용","특성 사다리 · 9개 다음은 13개","고유 특성은 제외해요. 멜의 R&B와 알룬의 HEARTSTEEL은 한 명만 있어도 켜져요. K/DA는 챔피언 수 대신 별을 합산해요.","19시즌 도감 · 특성 사다리 보상표"]
      ];
      const bar=line(out), list=add(out,"div");
      const q=query(bar,"패치·챔피언·아이템 검색",paint);
      const patch=select(bar,"패치",["전체 패치",...new Set(entries.map(x=>x[0]))],"전체 패치",paint);
      function paint(){
        list.replaceChildren();
        entries.forEach(([p,tag,title,body,src])=>{
          if(patch.value!=="전체 패치"&&p!==patch.value || q.value&&!matches([p,tag,title,body].join(" "),q.value))return;
          const box=add(list,"div","lab-box");
          add(box,"small",null,p+" · "+tag);add(box,"h3",null,title);add(box,"p",null,body);note(box,src);
          if(title.includes("사다리"))button(box,"조합 찾기",()=>switchTo("ladder"));
        });
        if(!list.childElementCount)note(list,"일치하는 팁이 없어요");
      }
      paint();
    }

    function plan(d,board,main){
      const box=el("details","lab-plan");
      add(box,"summary",null,"진입 조건 · 초중후반 운영");
      const carry=board.find(b=>b.u===main && b.i?.length)||board.find(b=>b.i?.length);
      const early=Object.entries(d.early||{}).filter(([lv,names])=>Array.isArray(names)&&names.length);
      const goal=board.filter(b=>b.s>=3).map(b=>b.u), rollLevel=d.roll?.[0]||d.level;
      const core=carry?carry.u+" "+carry.i.slice(0,2).join(" · "):"주력 챔피언의 핵심 아이템";
      const entry=early.length?early[0][1].slice(0,3).join(" · ")+" 중 두 명 이상이 보이고 ":"";
      add(box,"p",null,"진입  "+entry+core+" 재료가 맞을 때 고려해요.");
      if (isReroll(d) && goal.length) add(box,"p",null,"정찰  "+goal[0]+"을 모으는 상대가 많으면 리롤 전에 다른 덱을 검토하세요.");
      if (isReroll(d) && main==="바드") add(box,"p",null,"재즈 효과를 높이는 이거나 들어봐나 3단계 군단이 나오면 진입하기 좋아요.");
      if (isReroll(d) && main==="키아나") add(box,"p",null,"초반 케넨 2성과 릴리아로 연승을 노리고 밤의 끝자락을 먼저 준비해요.");
      if(early.length)add(box,"p",null,"초반  "+early.slice(0,2).map(([lv,team])=>lv+"렙 "+team.join(" · ")).join(" → "));
      else add(box,"p",null,"초반  먼저 나온 2성 챔피언에게 아이템을 맡기고 전열을 채워요.");
      const when=(d.timeline||[]).find(t=>t[1]===rollLevel);
      add(box,"p",null,"중반  "+(when?when[0]+" 전후 ":"")+rollLevel+"렙에서 "+(goal.length?goal.slice(0,3).join(" · ")+" 3성을 노려요. 겹치면 남은 장수를 먼저 확인하세요.":"전열과 주력 챔피언 2성을 우선해요."));
      const locks=board.filter(b=>unlockOf(b.u)).map(b=>b.u);
      add(box,"p",null,"후반  "+d.level+"렙 완성을 목표로 "+(locks.length?locks.join(" · ")+" 해금 조건을 확인해요.":"상대 주력 챔피언을 보고 배치를 조정해요."));
      note(box,"메타 최종 보드·레벨 통계로 만든 운영 예시예요. 진입 기준은 추천 조건이에요.");
      if(carry)button(box,carry.u+" 아이템 비교",()=>switchTo("fit","unit",carry.u));
      return box;
    }
    return {show,link,plan};
  })();
