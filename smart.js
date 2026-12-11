/* Smart Inventory UI & local assistant extension. Works with the existing stock engine. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const day0 = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
  const daysTo = (date) => Math.ceil((new Date(`${date}T00:00:00`).getTime() - day0().getTime()) / 86400000);
  const qty = (item) => typeof getTotalInEceran === 'function' ? getTotalInEceran(item) : 0;
  let sortMode = 'fefo', selected = new Set(), pendingAction = null;
  const stock = () => Array.isArray(daftarStok) ? daftarStok : [];
  const soonest = item => (item.batches || []).filter(b => b.kuantitas > 0 && b.expDate).sort((a,b)=>a.expDate.localeCompare(b.expDate))[0];
  const fmt = n => new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format(Number(n)||0);
  const getExpiry = item => { const b=soonest(item); return b ? daysTo(b.expDate) : Infinity; };

  // Enhance original renderer without replacing its inventory logic.
  const originalRender = window.renderStockData || (typeof renderStockData === 'function' ? renderStockData : null);
  if (originalRender) {
    const wrapped = function() {
      const cards = document.querySelectorAll('#stockContainer .stock-card');
      // Existing renderer is allowed to rebuild the cards; sorting is applied to DOM below.
      originalRender();
      const list = $('stockContainer')?.querySelector('.stock-list');
      if (list) {
        const nodes = [...list.children];
        nodes.sort((a,b) => {
          const ia = Number(a.dataset.itemId), ib = Number(b.dataset.itemId);
          const A = stock().find(x=>Number(x.id)===ia), B = stock().find(x=>Number(x.id)===ib);
          if(!A||!B) return 0;
          if(sortMode==='low') return qty(A)-qty(B);
          if(sortMode==='high') return qty(B)-qty(A);
          if(sortMode==='az') return A.namaBahan.localeCompare(B.namaBahan,'id');
          return getExpiry(A)-getExpiry(B);
        }); nodes.forEach(n=>list.appendChild(n));
      }
      decorateCards(); updateBulk(); renderInsights();
    };
    // Expose wrapper for all subsequent actions and refresh existing UI.
    window.renderStockData = wrapped;
  }

  function decorateCards(){
    document.querySelectorAll('#stockContainer .stock-card').forEach(card=>{
      const name=card.querySelector('.stock-name')?.textContent?.trim();
      const item=stock().find(x=>x.namaBahan===name);
      if(!item) return;
      card.dataset.itemId=item.id; card.classList.add('enhanced-stock-card');
      if(!card.querySelector('.select-item')){
        const selector=document.createElement('label'); selector.className='select-item';
        selector.innerHTML=`<input type="checkbox" aria-label="Pilih ${esc(item.namaBahan)}" ${selected.has(String(item.id))?'checked':''}>`;
        selector.querySelector('input').addEventListener('change',e=>{e.target.checked?selected.add(String(item.id)):selected.delete(String(item.id));updateBulk();});
        card.prepend(selector);
      }
      const total=qty(item), min=Number(item.minStock)||0, pct=min>0?Math.min(100,total/min*100):100;
      if(!card.querySelector('.stock-progress')){
        const prog=document.createElement('div'); prog.className='stock-progress-wrap';
        prog.innerHTML=`<div class="progress-caption"><span>Level stok vs minimum</span><b>${fmt(total)} / ${fmt(min)} ${esc(item.hasEceran?item.satuanKecil:item.satuanBesar)}</b></div><div class="stock-progress"><i style="width:${pct}%"></i></div>`;
        card.querySelector('.stock-info')?.append(prog);
      }
      const exp=getExpiry(item);
      if(!card.querySelector('.expiry-countdown') && Number.isFinite(exp)){
        const el=document.createElement('div'); el.className=`expiry-countdown ${exp<0?'expired':exp<=7?'urgent':''}`;
        el.textContent=exp<0?`Lewat ${Math.abs(exp)} hari dari tanggal exp`:`${exp===0?'Kadaluwarsa hari ini':`${exp} hari menuju kadaluwarsa`}`;
        card.querySelector('.badges-container')?.append(el);
      }
      if(!card.dataset.detailBound){card.dataset.detailBound='1';card.addEventListener('click',e=>{if(e.target.closest('button,input,label'))return;openDetail(card.dataset.itemId);});}
    });
  }
  const observer = new MutationObserver(()=>{ if($('stockContainer')?.children.length) decorateCards(); });
  observer.observe($('stockContainer'),{childList:true,subtree:true});

  $('quickSort')?.addEventListener('change',e=>{sortMode=e.target.value; if(typeof renderStockData==='function')renderStockData();});
  $('selectVisible')?.addEventListener('change',e=>{
    document.querySelectorAll('#stockContainer .select-item input').forEach(ch=>{ch.checked=e.target.checked;const id=ch.closest('.stock-card')?.dataset.itemId;if(id)e.target.checked?selected.add(id):selected.delete(id);});updateBulk();
  });
  function updateBulk(){ $('selectedCount').textContent=selected.size; $('bulkDelete').disabled=!selected.size; }
  $('bulkDelete')?.addEventListener('click',()=>{
    if(!selected.size)return;
    showConfirm(`Hapus ${selected.size} bahan terpilih? Tindakan ini tidak dapat dibatalkan.`,()=>{
      daftarStok=daftarStok.filter(i=>!selected.has(String(i.id))); selected.clear(); saveDataToStorage(); renderStockData(); showToast('Bahan terpilih berhasil dihapus.','success');
    });
  });

  function openDetail(id){
    const item=stock().find(x=>String(x.id)===String(id));if(!item)return;
    const batches=[...(item.batches||[])].sort((a,b)=>(a.expDate||'').localeCompare(b.expDate||''));
    const total=qty(item),min=Number(item.minStock)||0;
    $('detailContent').innerHTML=`<span class="ai-kicker">DETAIL PERSEDIAAN</span><h2>${esc(item.namaBahan)}</h2><p class="detail-sub">${esc(item.kategori||'Tanpa kategori')} · Gudang ${esc(item.lokasiGudang||'-')}</p><div class="detail-metrics"><div><small>Total tersedia</small><strong>${fmt(total)} ${esc(item.hasEceran?item.satuanKecil:item.satuanBesar)}</strong></div><div><small>Stok minimum</small><strong>${fmt(min)}</strong></div></div><h3>Batch · prioritas FEFO</h3>${batches.length?batches.map(b=>{const d=daysTo(b.expDate);return `<div class="detail-batch"><div><b>${esc(b.expDate||'Tanpa tanggal')}</b><small>${fmt(b.kuantitas)} ${esc(item.satuanBesar)}</small></div><span class="${d<=7?'urgent':''}">${d<0?`Lewat ${Math.abs(d)} hari`:d===0?'Hari ini':`${d} hari lagi`}</span></div>`}).join(''):'<p class="muted">Tidak ada batch.</p>'}<div class="detail-actions"><button class="btn-submit" id="detailIssue">− Keluarkan stok</button><button class="btn-submit" id="detailAdd">＋ Tambah batch</button><button class="btn-action" id="detailEdit">Edit bahan</button></div>`;
    $('detailDrawer').classList.add('open');$('detailBackdrop').classList.add('show');
    $('detailIssue').onclick=()=>{closeDetail();openIssueModal(item.id);};$('detailAdd').onclick=()=>{closeDetail();openAddBatchModal(item.id);};$('detailEdit').onclick=()=>{closeDetail();openEditModal(item.id);};
  }
  function closeDetail(){$('detailDrawer').classList.remove('open');$('detailBackdrop').classList.remove('show');}
  $('detailClose').onclick=closeDetail;$('detailBackdrop').onclick=closeDetail;


  // AI advisor: local-first, safe inline actions.
  window.openDetail = openDetail;
  function expiryItems(){return stock().flatMap(i=>(i.batches||[]).filter(b=>b.kuantitas>0&&b.expDate).map(b=>({item:i,b,days:daysTo(b.expDate)}))).sort((a,b)=>a.days-b.days);}
  function restockItems(){return stock().map(i=>{const total=qty(i),min=Number(i.minStock)||0;return {item:i,total,min,suggest:Math.max(0,Math.ceil(Math.max(min*1.5,min)-total))};}).filter(x=>x.total<=x.min).sort((a,b)=>(a.total-a.min)-(b.total-b.min));}
  function statusOf(item){const total=qty(item);return total<=0?'KOSONG':total<=Number(item.minStock||0)?'MENIPIS':'AMAN';}
  function actionButtons(item){return `<div class="ai-actions"><button type="button" data-action="add" data-id="${esc(item.id)}">＋ Restock</button><button type="button" data-action="issue" data-id="${esc(item.id)}">− Keluarkan</button><button type="button" data-action="detail" data-id="${esc(item.id)}">Lihat Detail</button></div>`;}
  function renderInsights(){
    const exp=expiryItems().filter(x=>x.days<=14),rest=restockItems();
    if(!$('aiInsights'))return;
    $('aiInsights').innerHTML=`<div class="insight-card"><span>EXPIRY ≤ 14 HARI</span><b>${exp.length}</b><small>${exp[0]?`${esc(exp[0].item.namaBahan)} · ${exp[0].days<0?'terlewat':exp[0].days+' hari'}`:'Tidak ada batch kritis'}</small></div><div class="insight-card"><span>PERLU RESTOCK</span><b>${rest.length}</b><small>${rest[0]?`Prioritas: ${esc(rest[0].item.namaBahan)}`:'Stok di atas minimum'}</small></div>`;
  }
  function stockCard(item){
    const total=qty(item),unit=item.hasEceran?item.satuanKecil:item.satuanBesar;
    const batches=[...(item.batches||[])].sort((a,b)=>(a.expDate||'').localeCompare(b.expDate||''));
    return `<article class="ai-stock-result"><div class="ai-result-top"><strong>${esc(item.namaBahan)}</strong><span class="ai-state ${statusOf(item).toLowerCase()}">${statusOf(item)}</span></div><p><b>${fmt(total)} ${esc(unit)}</b> tersedia · minimum ${fmt(item.minStock||0)} ${esc(unit)}</p><small>Gudang ${esc(item.lokasiGudang||'-')} · ${item.hasEceran?`1 ${esc(item.satuanBesar)} = ${fmt(item.isiPerKardus)} ${esc(item.satuanKecil)} · stok eceran ${fmt(item.stokEceran||0)}`:'Tanpa satuan eceran'}</small><div class="ai-batches"><b>Batch FEFO</b>${batches.length?batches.map(b=>`<div><span>${esc(b.expDate||'Tanpa tanggal')}</span><strong>${fmt(b.kuantitas)} ${esc(item.satuanBesar)}</strong></div>`).join(''):'<small>Tidak ada batch tersedia.</small>'}</div>${actionButtons(item)}</article>`;
  }
  function localAnswer(q){
    const s=q.toLowerCase(),critical=expiryItems().filter(x=>x.days<=14),rest=restockItems();
    const named=stock().filter(i=>s.includes(i.namaBahan.toLowerCase()));
    if(/^(cek stok|sisa berapa|stok)\b/.test(s)||/sisa berapa/.test(s)){
      const item=named.sort((a,b)=>b.namaBahan.length-a.namaBahan.length)[0];
      if(item)return stockCard(item);
      return `Nama bahan belum cocok. Bahan terdaftar: ${stock().slice(0,12).map(i=>esc(i.namaBahan)).join(', ')||'belum ada'}.`;
    }
    if(/kadaluwarsa|expired|expiry|exp terdekat|fefo/.test(s))return critical.length?`<p><b>Prioritas FEFO · 14 hari</b></p>${critical.slice(0,10).map(x=>`<div class="ai-list-item"><div><b>${esc(x.item.namaBahan)}</b> <span class="ai-state expiry">EXPIRY</span><small>${fmt(x.b.kuantitas)} ${esc(x.item.satuanBesar)} · exp ${esc(x.b.expDate)} · ${x.days<0?`lewat ${Math.abs(x.days)} hari`:x.days===0?'hari ini':x.days+' hari lagi'}</small></div>${actionButtons(x.item)}</div>`).join('')}`:'Tidak ada batch yang akan kadaluwarsa dalam 14 hari.';
    if(/restock|beli|reorder|pembelian|menipis|kosong/.test(s))return rest.length?`<p><b>Bahan yang perlu perhatian</b></p>${rest.map(x=>`<div class="ai-list-item"><div><b>${esc(x.item.namaBahan)}</b> <span class="ai-state ${statusOf(x.item).toLowerCase()}">${statusOf(x.item)}</span><small>Tersedia ${fmt(x.total)} · minimum ${fmt(x.min)} · saran tambah ${fmt(x.suggest)} ${esc(x.item.hasEceran?x.item.satuanKecil:x.item.satuanBesar)}</small></div>${actionButtons(x.item)}</div>`).join('')}`:'Tidak ada stok menipis atau kosong.';
    const wh=s.match(/gudang\s+(besar|kering|basah|offices?)/);
    if(wh){const key=wh[1].startsWith('office')?'offices':wh[1],items=stock().filter(i=>i.lokasiGudang===key);return items.length?`<p><b>Gudang ${esc(key)}</b> · ${items.length} jenis bahan</p>${items.map(i=>`<div class="ai-list-item"><div><b>${esc(i.namaBahan)}</b><small>${fmt(qty(i))} ${esc(i.hasEceran?i.satuanKecil:i.satuanBesar)}</small></div>${actionButtons(i)}</div>`).join('')}`:`Belum ada bahan di gudang ${key}.`;}
    if(/ringkas|kondisi|dashboard|stok hari ini/.test(s))return `Ringkasan persediaan: <b>${stock().length}</b> jenis bahan, <b>${rest.length}</b> perlu restock, <b>${critical.length}</b> batch expiry ≤14 hari, dan ${(Array.isArray(riwayatStok)?riwayatStok:[]).length} catatan riwayat.`;
    if(named.length)return named.map(stockCard).join('');
    return `Saya membaca ${stock().length} bahan dari penyimpanan lokal. Saya bisa cek stok, FEFO/expiry, rekomendasi restock, ringkasan gudang, atau menyiapkan transaksi. Contoh: <b>cek stok Indomie</b>, <b>buka 2 dus Indomie</b>, <b>opname Indomie jadi 12</b>.`;
  }
  function addMessage(content,who='assistant',html=false){
    const el=document.createElement('div');el.className=`ai-message ${who}`;
    if(html)el.innerHTML=content;else el.textContent=content;
    $('aiChat').append(el);$('aiChat').scrollTop=$('aiChat').scrollHeight;return el;
  }
  function typing(){const el=addMessage('<span class="typing-dots"><i></i><i></i><i></i></span>','assistant',true);el.classList.add('typing-message');return el;}
  function findItem(name){const n=name.trim().toLowerCase();return stock().find(i=>i.namaBahan.toLowerCase()===n)||stock().find(i=>i.namaBahan.toLowerCase().includes(n));}
  function parseAction(q){
    let m=q.match(/^\s*(?:keluarkan|keluar|pakai|gunakan)\s+([\d.,]+)\s*([\p{L}]+)\s+(.+?)\s*$/iu);
    if(m){const amount=Number(m[1].replace(',','.')),unit=m[2].toLowerCase(),item=findItem(m[3]);if(!item)return {error:`Bahan "${m[3]}" tidak ditemukan.`};const source=item.hasEceran&&unit===String(item.satuanKecil).toLowerCase()?'eceran':'batch';return {type:'issue',item,amount,source,unit};}
    m=q.match(/^\s*(?:tambah|masuk|restock)\s+([\d.,]+)\s*([\p{L}]+)\s+(.+?)\s+exp\s+(\d{4}-\d{2}-\d{2})\s*$/iu);
    if(m){const amount=Number(m[1].replace(',','.')),unit=m[2].toLowerCase(),item=findItem(m[3]);if(!item)return {type:'new',amount,unit,name:m[3],exp:m[4]};return {type:'add',item,amount,exp:m[4],unit};}
    m=q.match(/^\s*buka\s+([\d.,]+)\s+([\p{L}]+)\s+(.+?)\s*$/iu);
    if(m){const item=findItem(m[3]);if(!item)return {error:`Bahan "${m[3]}" tidak ditemukan.`};if(!item.hasEceran)return {error:`${item.namaBahan} tidak menggunakan satuan eceran.`};if(m[2].toLowerCase()!==String(item.satuanBesar).toLowerCase())return {error:`Gunakan satuan ${item.satuanBesar} untuk membuka kardus.`};return {type:'move',item,amount:Number(m[1].replace(',','.'))};}
    m=q.match(/^\s*opname\s+(.+?)\s+jadi\s+([\d.,]+)\s*$/iu);
    if(m){const item=findItem(m[1]);if(!item)return {error:`Bahan "${m[1]}" tidak ditemukan.`};return {type:'opname',item,amount:Number(m[2].replace(',','.'))};}
    return null;
  }
  function showActionCard(a){
    pendingAction=a;const item=a.item;let before=qty(item),after=before,desc='',unit=item.hasEceran?item.satuanKecil:item.satuanBesar;
    if(a.type==='issue'){after=Math.max(0,before-a.amount);desc=`Pengeluaran ${fmt(a.amount)} ${esc(a.unit)} · sumber ${a.source==='eceran'?'eceran':'batch utama (FEFO)'}`;}
    if(a.type==='add'){after=before+a.amount*(item.hasEceran?item.isiPerKardus:1);desc=`Tambah batch ${fmt(a.amount)} ${esc(item.satuanBesar)} · exp ${esc(a.exp)}`;}
    if(a.type==='move'){after=before;desc=`Buka ${fmt(a.amount)} ${esc(item.satuanBesar)} → ${fmt(a.amount*(item.isiPerKardus||1))} ${esc(item.satuanKecil)} eceran`;}
    if(a.type==='opname'){desc=`Opname total menjadi ${fmt(a.amount)} ${esc(unit)}. Sistem akan membuka form opname untuk rincian fisik.`;}
    const html=`<div class="ai-confirm-card"><span class="ai-kicker">KONFIRMASI AKSI</span><h3>${esc(item.namaBahan)}</h3><p>${desc}</p><div class="ai-before-after"><div><small>Stok saat ini</small><b>${fmt(before)} ${esc(unit)}</b></div><div><small>Perkiraan setelah aksi</small><b>${fmt(after)} ${esc(unit)}</b></div></div><div class="ai-confirm-buttons"><button type="button" data-confirm="yes">Konfirmasi &amp; Jalankan</button><button type="button" data-confirm="no">Batal</button></div></div>`;
    addMessage(html,'assistant',true);
  }
  function executeAction(a){
    const item=a.item;
    if(a.type==='issue'){
      if(a.source==='eceran'){if((item.stokEceran||0)<a.amount)return showToast('Stok eceran tidak mencukupi.','danger');item.stokEceran-=a.amount;catatRiwayat(item.namaBahan,'Keluar',a.amount,getSisaText(item),item.satuanKecil,'Dimasak','AI Smart Assistant');saveDataToStorage();renderStockData();showToast('Pengeluaran berhasil.','success');}
      else {const available=item.batches.reduce((s,b)=>s+b.kuantitas,0);if(available<a.amount)return showToast('Stok batch utama tidak mencukupi.','danger');executeIssueBatchStock(item,a.amount,null,'Dimasak','AI Smart Assistant');}
    }else if(a.type==='add'){
      if(a.exp<new Date().toISOString().slice(0,10))return showToast('Tanggal expiry sudah lewat.','danger');
      if(a.unit!==String(item.satuanBesar).toLowerCase())return showToast(`Satuan harus ${item.satuanBesar}.`,'warning');
      item.batches.push({idBatch:Date.now(),kuantitas:a.amount,expDate:a.exp});catatRiwayat(item.namaBahan,'Masuk',a.amount,getSisaText(item),item.satuanBesar,'AI Smart Assistant','Batch baru');saveDataToStorage();renderStockData();showToast('Batch berhasil ditambahkan.','success');
    }else if(a.type==='move'){
      if(!Number.isFinite(a.amount)||a.amount<=0)return showToast('Jumlah tidak valid.','danger');
      $('aiPanel').classList.remove('open');openMoveEceranModal(item.id);$('eceranQty').value=a.amount;$('eceranQty').dispatchEvent(new Event('input',{bubbles:true}));
    }else if(a.type==='opname'){
      $('aiPanel').classList.remove('open');openOpnameModal(item.id);
      $('opnameActualBatch').value=a.amount;
      $('opnameActualBatch').dispatchEvent(new Event('input',{bubbles:true}));
      if(item.hasEceran)$('opnameActualEceran').focus();
      showToast('Form opname disiapkan. Periksa rincian fisik lalu simpan.','primary');
    }
  }
  async function handlePrompt(q){
    addMessage(q,'user');const action=parseAction(q);
    if(action?.error){addMessage(action.error);return;}
    if(action){if(action.type==='new'){addMessage(`Bahan ${esc(action.name)} belum terdaftar. Tambahkan melalui formulir Input Bahan Baru.`);return;}showActionCard(action);return;}
    const wait=typing();let answer=localAnswer(q);
    const key=$('aiKey').value.trim(),endpoint=$('aiEndpoint').value.trim(),model=$('aiModel').value.trim()||'gpt-4o-mini';
    if(key&&endpoint){
      try{
        const context={stok:stock().map(i=>({id:i.id,namaBahan:i.namaBahan,hasEceran:!!i.hasEceran,satuanBesar:i.satuanBesar,satuanKecil:i.satuanKecil,isiPerKardus:i.isiPerKardus,stokEceran:i.stokEceran,batches:i.batches,minStock:i.minStock,lokasiGudang:i.lokasiGudang,totalTersedia:qty(i)})),riwayat:(Array.isArray(riwayatStok)?riwayatStok:[]).slice(0,100)};
        const system=`Anda adalah asisten inventaris. Jawab Bahasa Indonesia dan hanya gunakan data JSON sebagai fakta. Struktur: hasEceran menentukan apakah konversi eceran aktif; satuanBesar adalah satuan batch/kardus; satuanKecil adalah satuan eceran; isiPerKardus adalah jumlah satuan kecil per satuan besar; stokEceran adalah stok lepas; batches berisi kuantitas dalam satuanBesar dan expDate. totalTersedia adalah total ekuivalen satuan terkecil. Jangan pernah mengarang konversi atau stok. Dilarang mengubah data atau mengklaim transaksi berhasil. Berikan jawaban HTML sederhana yang aman (p, ul, li, strong); jangan gunakan script, style, form, atau event handler. Semua aksi harus dikonfirmasi aplikasi.`;
        const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({model,messages:[{role:'system',content:system},{role:'user',content:`Data inventaris JSON:\n${JSON.stringify(context)}\nPertanyaan: ${q}`}],temperature:0.2})});
        if(!res.ok)throw new Error(`HTTP ${res.status}`);const data=await res.json();answer=sanitizeAI(data.choices?.[0]?.message?.content||answer);
      }catch(err){answer+=`<p class="ai-muted">AI eksternal tidak tersedia (${esc(err.message)}). Jawaban lokal digunakan.</p>`;}
    }
    wait.remove();addMessage(answer,'assistant',true);
  }
  function sanitizeAI(html){const template=document.createElement('template');template.innerHTML=String(html);template.content.querySelectorAll('script,style,iframe,object,form,button,input,svg').forEach(n=>n.remove());template.content.querySelectorAll('*').forEach(n=>[...n.attributes].forEach(a=>{if(a.name.startsWith('on')||a.name==='style'||a.name==='src')n.removeAttribute(a.name);}));return template.innerHTML;}
  function renderAutocomplete(value){
    const host=$('aiAutocomplete');if(!host)return;const q=value.trim().toLowerCase();if(!q){host.innerHTML='';return;}
    const suggestions=[];
    if(/^(kel|kelu|keluarkan)/.test(q))suggestions.push('Keluarkan 1 '+(stock()[0]?.hasEceran?stock()[0].satuanKecil:stock()[0]?.satuanBesar||'pcs')+' '+(stock()[0]?.namaBahan||'nama bahan'));
    if(/^(tam|tambah|masuk)/.test(q))suggestions.push('Tambah 1 '+(stock()[0]?.satuanBesar||'dus')+' '+(stock()[0]?.namaBahan||'nama bahan')+' exp 2027-12-31');
    if(/^buka/.test(q))suggestions.push('Buka 2 '+(stock().find(i=>i.hasEceran)?.satuanBesar||'dus')+' '+(stock().find(i=>i.hasEceran)?.namaBahan||'nama bahan'));
    stock().filter(i=>i.namaBahan.toLowerCase().includes(q)).slice(0,4).forEach(i=>suggestions.push(`Cek stok ${i.namaBahan}`));
    host.innerHTML=[...new Set(suggestions)].slice(0,5).map(x=>`<button type="button">${esc(x)}</button>`).join('');
    host.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{$('aiPrompt').value=b.textContent;$('aiPrompt').focus();renderAutocomplete(b.textContent);}));
  }
  $('aiChat')?.addEventListener('click',e=>{
    const btn=e.target.closest('button');if(!btn)return;
    const id=btn.dataset.id,item=stock().find(i=>String(i.id)===String(id));
    if(btn.dataset.action&&item){if(btn.dataset.action==='add')openAddBatchModal(item.id);if(btn.dataset.action==='issue')openIssueModal(item.id);if(btn.dataset.action==='detail')openDetail(item.id);}
    if(btn.dataset.confirm==='no'){pendingAction=null;addMessage('Aksi dibatalkan. Tidak ada data yang diubah.');}
    if(btn.dataset.confirm==='yes'&&pendingAction){const a=pendingAction;pendingAction=null;executeAction(a);}
  });
  $('aiFab')?.addEventListener('click',()=>{$('aiPanel').classList.add('open');$('aiPanel').setAttribute('aria-hidden','false');renderInsights();$('aiPrompt').focus();});
  $('aiClose')?.addEventListener('click',()=>{$('aiPanel').classList.remove('open');$('aiPanel').setAttribute('aria-hidden','true');});
  $('aiClear')?.addEventListener('click',()=>{$('aiChat').innerHTML='<div class="ai-message assistant">Percakapan dibersihkan. Ada yang ingin diperiksa dari stok?</div>';pendingAction=null;});
  $('aiForm')?.addEventListener('submit',e=>{e.preventDefault();const q=$('aiPrompt').value.trim();if(!q)return;$('aiPrompt').value='';renderAutocomplete('');handlePrompt(q);});
  $('aiPrompt')?.addEventListener('input',e=>renderAutocomplete(e.target.value));
  document.querySelectorAll('.ai-suggestions button').forEach(b=>b.addEventListener('click',()=>handlePrompt(b.dataset.prompt)));
  $('saveAiSettings')?.addEventListener('click',()=>{localStorage.setItem('mbg_ai_endpoint',$('aiEndpoint').value.trim());localStorage.setItem('mbg_ai_model',$('aiModel').value.trim());localStorage.setItem('mbg_ai_key',$('aiKey').value.trim());showToast('Pengaturan AI disimpan di browser ini.','success');updateEngineStatus();});
  $('toggleAiKey')?.addEventListener('click',()=>{$('aiKey').type=$('aiKey').type==='password'?'text':'password';$('toggleAiKey').textContent=$('aiKey').type==='password'?'Tampilkan':'Sembunyikan';});
  function updateEngineStatus(){const cloud=!!$('aiKey')?.value.trim()&&!!$('aiEndpoint')?.value.trim();$('aiEngineStatus').textContent=cloud?'Cloud AI Aktif':'Smart Engine Lokal';$('aiEngineStatus').classList.toggle('cloud',cloud);}
  $('testAiConnection')?.addEventListener('click',async()=>{const endpoint=$('aiEndpoint').value.trim(),key=$('aiKey').value.trim(),model=$('aiModel').value.trim()||'gpt-4o-mini';if(!endpoint||!key)return showToast('Isi endpoint dan API key terlebih dahulu.','warning');const b=$('testAiConnection');b.disabled=true;b.textContent='Menguji...';try{const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify({model,messages:[{role:'user',content:'Balas singkat: koneksi berhasil.'}],max_tokens:20})});if(!r.ok)throw new Error(`HTTP ${r.status}`);showToast('Koneksi API berhasil.','success');}catch(e){showToast(`Uji koneksi gagal: ${e.message}`,'danger');}finally{b.disabled=false;b.textContent='Test Connection';}});
  $('aiEndpoint').value=localStorage.getItem('mbg_ai_endpoint')||'';$('aiModel').value=localStorage.getItem('mbg_ai_model')||'gpt-4o-mini';$('aiKey').value=localStorage.getItem('mbg_ai_key')||'';updateEngineStatus();
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeDetail();$('aiPanel').classList.remove('open');}});
  window.addEventListener('load',()=>{setTimeout(()=>{decorateCards();renderInsights();},0);});
})();
