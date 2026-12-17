(function () {
  'use strict';

  // ---------- Provas (estrutura; os gabaritos NÃO ficam no código) ----------
  var EXAMS = [
    { id: '1a-d17', nome: '1º Ano · Dia 17 — Lógica + HTML/CSS', n: 30,
      partes: [{ nome: 'Lógica de Programação', de: 1, ate: 20 }, { nome: 'HTML e CSS', de: 21, ate: 30 }] },
    { id: '1a-d18', nome: '1º Ano · Dia 18 — Arquitetura e Manutenção', n: 30,
      partes: [{ nome: 'Arquitetura e Manutenção de Computadores', de: 1, ate: 30 }] },
    { id: '2a-d17', nome: '2º Ano · Dia 17 — Redes + Gerenciador', n: 30,
      partes: [{ nome: 'Redes de Computadores', de: 1, ate: 20 }, { nome: 'Gerenciador de Conteúdos', de: 21, ate: 30 }] },
    { id: '2a-d18', nome: '2º Ano · Dia 18 — Design Gráfico + Banco de Dados', n: 15,
      partes: [{ nome: 'Design Gráfico', de: 1, ate: 10 }, { nome: 'Banco de Dados', de: 11, ate: 15 }] }
  ];
  var byId = {}; EXAMS.forEach(function (e) { byId[e.id] = e; });

  // ---------- Armazenamento local ----------
  function load(k, def) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }
  function store(k, v) { localStorage.setItem(k, JSON.stringify(v)); }
  var keys = load('lar_keys', {});       // { examId: "ACBD..." }
  var results = load('lar_results', {}); // { examId: { "07": { a:[...], t:timestamp } } }
  var examId = load('lar_exam', EXAMS[0].id);
  if (!byId[examId]) examId = EXAMS[0].id;

  // Gabarito por link: ...#gab=1a-d17:ACBD...,2a-d18:DBCA...
  (function importFromHash() {
    var m = /gab=([^&]+)/.exec(location.hash);
    if (!m) return;
    var got = [];
    decodeURIComponent(m[1]).split(',').forEach(function (part) {
      var p = part.split(':'), id = p[0], k = (p[1] || '').toUpperCase().replace(/[^A-E]/g, '');
      if (byId[id] && k.length === byId[id].n) { keys[id] = k; got.push(id); }
    });
    store('lar_keys', keys);
    history.replaceState(null, '', location.pathname + location.search);
    if (got.length) { examId = got[0]; store('lar_exam', examId); setTimeout(function () { alert('Gabarito salvo neste aparelho: ' + got.map(function (i) { return byId[i].nome; }).join('; ')); }, 300); }
  })();

  var $ = function (s) { return document.querySelector(s); };
  var exam = function () { return byId[examId]; };

  // ---------- Correção ----------
  function grade(ex, answers) { // answers: array de 'A'..'E' | null | 'X'
    var key = keys[ex.id];
    var partes = ex.partes.map(function (p) {
      var ac = 0, tot = p.ate - p.de + 1;
      for (var q = p.de; q <= p.ate; q++) if (key && answers[q - 1] === key[q - 1]) ac++;
      return { nome: p.nome, acertos: ac, total: tot, nota: Math.round(ac / tot * 100) / 10 };
    });
    return partes;
  }
  function fmt(n) { return n.toFixed(1).replace('.', ','); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ---------- Seletor de prova e abas ----------
  var sel = $('#exam');
  EXAMS.forEach(function (e) { var o = document.createElement('option'); o.value = e.id; o.textContent = e.nome; sel.appendChild(o); });
  sel.value = examId;
  sel.onchange = function () { examId = sel.value; store('lar_exam', examId); resetScan(); refresh(); };

  var tab = 'ler';
  document.querySelectorAll('nav button').forEach(function (b) {
    b.onclick = function () {
      tab = b.dataset.tab;
      document.querySelectorAll('nav button').forEach(function (x) { x.classList.toggle('on', x === b); });
      ['ler', 'notas', 'gab'].forEach(function (t) { $('#tab-' + t).classList.toggle('hide', t !== tab); });
      refresh();
    };
  });

  function refresh() {
    $('#noKey').classList.toggle('hide', !!keys[examId]);
    if (tab === 'notas') renderNotas();
    if (tab === 'gab') renderKeys();
  }

  // ---------- Câmera e leitura ----------
  var video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
  var proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });
  var stream = null, worker = null, busy = false, locked = false, last = null, streak = 0, lastSig = '', reqId = 0;
  var PROC_MAX = 1200;

  try { worker = new Worker('worker.js'); worker.onmessage = function (e) { busy = false; onResult(e.data); }; }
  catch (e) { worker = null; }

  function setStatus(t, ok) { var s = $('#status'); s.textContent = t; s.classList.toggle('lock', !!ok); }

  $('#startCam').onclick = startCam;
  function startCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('Este navegador não permite câmera aqui. Use “Ler de uma foto”.'); return;
    }
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(function (s) {
        stream = s; video.srcObject = s; video.play();
        $('#startCam').classList.add('hide');
        var track = s.getVideoTracks()[0];
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.torch) {
          var on = false, tb = $('#torch'); tb.classList.remove('hide');
          tb.onclick = function () { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }); };
        }
        if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
        setStatus('Aponte para o CARTÃO-RESPOSTA com os 5 quadrados pretos visíveis');
        requestAnimationFrame(loop);
      })
      .catch(function (err) { setStatus('Não consegui abrir a câmera (' + err.name + '). Permita o acesso ou use “Ler de uma foto”.'); });
  }

  var lastSent = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (!stream || locked || busy || video.readyState < 2 || tab !== 'ler') return;
    if (ts - lastSent < 120) return;
    lastSent = ts;
    grabAndRead(video, video.videoWidth, video.videoHeight);
  }

  function grabAndRead(src, w, h) {
    var sc = Math.min(1, PROC_MAX / Math.max(w, h));
    proc.width = Math.round(w * sc); proc.height = Math.round(h * sc);
    pctx.drawImage(src, 0, 0, proc.width, proc.height);
    var img = pctx.getImageData(0, 0, proc.width, proc.height);
    busy = true; reqId++;
    if (worker) worker.postMessage({ id: reqId, buffer: img.data.buffer, width: img.width, height: img.height, n: 30 }, [img.data.buffer]);
    else setTimeout(function () { busy = false; onResult(OMR.readSheet(img, 30)); }, 0);
  }

  function sigOf(r) {
    return r.numero + '|' + r.answers.slice(0, exam().n).map(function (a) { return a.status === 'multipla' ? 'X' : (a.letter || '-'); }).join('');
  }

  var fromPhoto = false;
  function onResult(r) {
    if (locked) return;
    drawOverlay(r, false);
    if (!r.found) {
      streak = 0;
      setStatus(r.outOfFrame ? 'Afaste um pouco: o cartão está saindo da tela' : 'Procurando os 5 quadrados pretos do cartão…');
      if (fromPhoto) { fromPhoto = false; alert('Não encontrei o cartão-resposta nesta foto. Tire outra com os 5 quadrados pretos visíveis.'); }
      return;
    }
    var sig = sigOf(r);
    if (sig === lastSig) streak++; else { streak = 1; lastSig = sig; }
    if (streak >= 3 || fromPhoto) { fromPhoto = false; lock(r); }
    else setStatus('Cartão encontrado — segure firme… (' + streak + '/3)');
  }

  function videoRect() { // área onde o vídeo aparece dentro do palco (object-fit: contain)
    var W = overlay.clientWidth, H = overlay.clientHeight;
    var vw = proc.width, vh = proc.height;
    var s = Math.min(W / vw, H / vh);
    return { s: s, x: (W - vw * s) / 2, y: (H - vh * s) / 2, W: W, H: H };
  }

  function drawOverlay(r, withFrame) {
    var dpr = window.devicePixelRatio || 1;
    overlay.width = overlay.clientWidth * dpr; overlay.height = overlay.clientHeight * dpr;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!proc.width) return;
    var R = videoRect();
    if (withFrame) { octx.fillStyle = '#000'; octx.fillRect(0, 0, R.W, R.H); octx.drawImage(proc, R.x, R.y, proc.width * R.s, proc.height * R.s); }
    if (!r || !r.corners) return;
    var P = function (p) { return [R.x + p[0] * R.s, R.y + p[1] * R.s]; };
    octx.lineWidth = 3; octx.strokeStyle = r.found ? '#2ee07a' : '#ffb400';
    octx.beginPath();
    r.corners.forEach(function (c, i) { var p = P(c); if (i) octx.lineTo(p[0], p[1]); else octx.moveTo(p[0], p[1]); });
    octx.closePath(); octx.stroke();
    if (!r.found || !r.H) return;
    var key = keys[examId] || '';
    var rad = Math.max(4, 7 * R.s * Math.hypot(r.corners[1][0] - r.corners[0][0], r.corners[1][1] - r.corners[0][1]) / 476 * 0.9);
    r.answers.slice(0, exam().n).forEach(function (a, i) {
      var bs = OMR.questionBubbles(i + 1);
      if (a.status === 'ok') {
        var idx = 'ABCDE'.indexOf(a.letter), p = P(OMR.project(r.H, bs[idx][0], bs[idx][1]));
        octx.strokeStyle = !key ? '#1d8fd1' : (key[i] === a.letter ? '#2ee07a' : '#ff3b3b');
        octx.beginPath(); octx.arc(p[0], p[1], rad, 0, 7); octx.stroke();
      } else {
        var p0 = P(OMR.project(r.H, bs[0][0] - 8, bs[0][1])), p4 = P(OMR.project(r.H, bs[4][0] + 8, bs[4][1]));
        octx.strokeStyle = '#ffb400'; octx.beginPath(); octx.moveTo(p0[0], p0[1]); octx.lineTo(p4[0], p4[1]); octx.stroke();
      }
      if (key && a.letter !== key[i]) { // mostra a correta em pontilhado
        var k = 'ABCDE'.indexOf(key[i]), pk = P(OMR.project(r.H, bs[k][0], bs[k][1]));
        octx.setLineDash([3, 3]); octx.strokeStyle = '#2ee07a'; octx.beginPath(); octx.arc(pk[0], pk[1], rad * 0.8, 0, 7); octx.stroke(); octx.setLineDash([]);
      }
    });
  }

  function beep() {
    try { if (navigator.vibrate) navigator.vibrate(120); } catch (e) {}
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      var ac = beep.ac || (beep.ac = new AC()), o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + 0.12);
    } catch (e) {}
  }

  // ---------- Resultado ----------
  var current = null; // { answers: [...], numero }
  function lock(r) {
    locked = true; beep();
    setStatus('Cartão lido ✓ confira abaixo', true);
    drawOverlay(r, true);
    current = { answers: r.answers.slice(0, exam().n).map(function (a) { return a.status === 'multipla' ? 'X' : a.letter; }), numero: r.numero };
    showResult();
    setTimeout(function () { $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  }

  function showResult() {
    var ex = exam(), key = keys[ex.id];
    var nv = $('#numView');
    nv.innerHTML = '<input class="num" id="numIn" inputmode="numeric" maxlength="2" placeholder="??">' +
      (current.numero == null ? ' <span class="pill bad">número não lido — digite</span>' : '');
    var ni = $('#numIn');
    ni.value = current.numero == null ? '' : pad(current.numero);
    ni.oninput = function () { var v = parseInt(ni.value, 10); current.numero = isNaN(v) ? null : v; checkDup(); };
    checkDup();
    var g = grade(ex, current.answers);
    $('#notas').innerHTML = key ? g.map(function (p) {
      return '<div class="nota"><b>' + p.nome + '</b><span class="v">' + fmt(p.nota) + '</span> <span class="s">' + p.acertos + ' de ' + p.total + ' acertos</span></div>';
    }).join('') : '<div class="muted">Sem gabarito: só as respostas lidas.</div>';
    $('#qs').innerHTML = current.answers.map(function (a, i) {
      var cls = a == null || a === 'X' ? 'nul' : (!key ? '' : a === key[i] ? 'ok' : 'bad');
      var txt = a == null ? '—' : a === 'X' ? '2+' : a;
      var mark = key ? (a === key[i] ? ' ✓' : ' ✗' + key[i]) : '';
      return '<div class="q ' + cls + '">' + pad(i + 1) + ' ' + txt + mark + '</div>';
    }).join('');
    $('#result').classList.remove('hide');
  }
  function checkDup() {
    var have = results[examId] && current.numero != null && results[examId][pad(current.numero)];
    $('#dupWarn').classList.toggle('hide', !have);
  }

  $('#save').onclick = function () {
    if (current.numero == null || current.numero < 0 || current.numero > 99) { alert('Digite o número do aluno.'); $('#numIn').focus(); return; }
    var k = pad(current.numero);
    results[examId] = results[examId] || {};
    if (results[examId][k] && !confirm('O aluno nº ' + k + ' já tem nota salva nesta prova. Substituir?')) return;
    results[examId][k] = { a: current.answers, t: Date.now() };
    store('lar_results', results);
    resetScan();
    setStatus('Salvo nº ' + k + ' ✓ — aponte para o próximo cartão', true);
  };
  $('#retry').onclick = resetScan;

  function resetScan() {
    locked = false; streak = 0; lastSig = ''; current = null;
    $('#result').classList.add('hide');
    drawOverlay(null);
    setStatus('Aponte para o CARTÃO-RESPOSTA com os 5 quadrados pretos visíveis');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('#photo').onchange = function (e) {
    var f = e.target.files[0]; if (!f) return;
    var img = new Image();
    img.onload = function () { resetScan(); fromPhoto = true; grabAndRead(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f);
    e.target.value = '';
  };

  // ---------- Notas ----------
  function renderNotas() {
    var ex = exam(), res = results[ex.id] || {}, nums = Object.keys(res).sort();
    $('#notasTitle').textContent = ex.nome;
    $('#notasCount').textContent = nums.length + ' aluno(s)';
    var head = '<tr><th>Nº</th>' + ex.partes.map(function (p) { return '<th>' + p.nome + '</th>'; }).join('') + '</tr>';
    var body = nums.map(function (n) {
      var g = grade(ex, res[n].a);
      return '<tr class="click" data-n="' + n + '"><td><b>' + n + '</b></td>' + g.map(function (p) {
        return '<td class="' + (p.nota < 6 ? 'low' : '') + '">' + fmt(p.nota) + ' <span class="muted">(' + p.acertos + '/' + p.total + ')</span></td>';
      }).join('') + '</tr>';
    }).join('');
    $('#tbl').innerHTML = head + (body || '<tr><td colspan="9" class="muted">Nenhum cartão lido ainda.</td></tr>');
    document.querySelectorAll('#tbl tr.click').forEach(function (tr) { tr.onclick = function () { showDetail(tr.dataset.n); }; });
    $('#detail').classList.add('hide');
  }
  function showDetail(n) {
    var ex = exam(), r = results[ex.id][n], key = keys[ex.id] || '';
    var d = $('#detail');
    d.innerHTML = '<div class="row" style="justify-content:space-between"><h2 style="margin:0">Aluno nº ' + n + '</h2>' +
      '<button class="btn bad" id="del">Apagar</button></div><div class="qs" style="margin-top:10px">' +
      r.a.map(function (a, i) {
        var cls = a == null || a === 'X' ? 'nul' : (!key ? '' : a === key[i] ? 'ok' : 'bad');
        return '<div class="q ' + cls + '">' + pad(i + 1) + ' ' + (a == null ? '—' : a === 'X' ? '2+' : a) + (key ? (a === key[i] ? ' ✓' : ' ✗' + key[i]) : '') + '</div>';
      }).join('') + '</div><p class="muted">Lido em ' + new Date(r.t).toLocaleString('pt-BR') + '</p>';
    d.classList.remove('hide');
    $('#del').onclick = function () { if (confirm('Apagar a nota do aluno nº ' + n + '?')) { delete results[ex.id][n]; store('lar_results', results); renderNotas(); } };
    d.scrollIntoView({ behavior: 'smooth' });
  }

  $('#csv').onclick = function () {
    var ex = exam(), res = results[ex.id] || {}, nums = Object.keys(res).sort();
    var rows = [['Prova', 'Nº'].concat(ex.partes.map(function (p) { return p.nome + ' (nota)'; }), ex.partes.map(function (p) { return p.nome + ' (acertos)'; }),
      Array.from({ length: ex.n }, function (_, i) { return 'Q' + pad(i + 1); }))];
    nums.forEach(function (n) {
      var g = grade(ex, res[n].a);
      rows.push([ex.nome, n].concat(g.map(function (p) { return fmt(p.nota); }), g.map(function (p) { return p.acertos + '/' + p.total; }),
        res[n].a.map(function (a) { return a == null ? '' : a === 'X' ? 'ANULADA' : a; })));
    });
    var csv = '\uFEFF' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'notas-' + ex.id + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  };
  $('#clear').onclick = function () {
    if (confirm('Apagar TODAS as notas de “' + exam().nome + '” neste aparelho?')) { delete results[examId]; store('lar_results', results); renderNotas(); }
  };

  // ---------- Gabaritos ----------
  function renderKeys() {
    var box = $('#keys');
    box.innerHTML = EXAMS.map(function (e) {
      return '<h3>' + e.nome + ' <span class="pill ' + (keys[e.id] ? 'ok' : 'bad') + '">' + (keys[e.id] ? 'ok' : 'falta') + '</span></h3>' +
        '<div class="muted">' + e.n + ' letras · ' + e.partes.map(function (p) { return p.nome + ' ' + pad(p.de) + '–' + pad(p.ate); }).join(' · ') + '</div>' +
        '<input class="key" data-id="' + e.id + '" autocomplete="off" spellcheck="false" placeholder="' + Array(e.n + 1).join('·') + '" value="' + (keys[e.id] || '') + '">' +
        '<div class="muted" data-msg="' + e.id + '"></div>';
    }).join('');
    box.querySelectorAll('input.key').forEach(function (inp) {
      inp.oninput = function () {
        var id = inp.dataset.id, e = byId[id], v = inp.value.toUpperCase().replace(/[^A-E]/g, '');
        var msg = box.querySelector('[data-msg="' + id + '"]');
        if (v.length === e.n) { keys[id] = v; store('lar_keys', keys); msg.textContent = '✓ salvo'; }
        else { if (keys[id] && v.length === 0) { delete keys[id]; store('lar_keys', keys); } msg.textContent = v.length + ' de ' + e.n + ' letras'; }
        refresh2();
      };
    });
  }
  function refresh2() { $('#noKey').classList.toggle('hide', !!keys[examId]); }

  window.addEventListener('resize', function () { if (!locked) drawOverlay(null); });
  refresh();
})();
