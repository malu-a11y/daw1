(() => {
  "use strict";

  const PPQ = 480;
  const STEPS_PER_BEAT = 4;
  const PITCH_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const DRUMS = [
    "Acoustic bass", "Bass drum", "Side stick", "Snare", "Hand clap", "Electric snare",
    "Low floor tom", "Closed hat", "High floor tom", "Pedal hat", "Low tom", "Open hat",
    "Low-mid tom", "Hi-mid tom", "Crash 1", "High tom", "Ride 1", "Chinese cymbal",
    "Ride bell", "Tambourine", "Splash", "Cowbell", "Crash 2", "Vibraslap",
    "Ride 2", "High bongo", "Low bongo", "Mute hi conga", "Open hi conga", "Low conga",
    "High timbale", "Low timbale", "High agogo", "Low agogo", "Cabasa", "Maracas",
    "Short whistle", "Long whistle", "Short guiro", "Long guiro", "Claves",
    "High wood block", "Low wood block", "Mute cuica", "Open cuica", "Mute triangle", "Open triangle"
  ].map((name, index) => [35 + index, name]);
  const els = {
    canvas: document.querySelector("#piano-roll"),
    viewport: document.querySelector("#roll-viewport"),
    tempo: document.querySelector("#tempo"),
    quantize: document.querySelector("#quantize"),
    status: document.querySelector("#status"),
    trackLabel: document.querySelector("#track-label"),
    play: document.querySelector("#play-button"),
    file: document.querySelector("#midi-file")
  };
  const ctx = els.canvas.getContext("2d");
  const state = {
    instrument: "piano",
    pianoLow: 48,
    pianoHigh: 71,
    tempo: 120,
    bars: 4,
    panMode: false,
    notes: [],
    nextId: 1,
    playhead: -1,
    dragging: null,
    audio: null,
    timers: [],
    saveTimer: null
  };
  let toastTimer = null;
  const layout = { label: 92, top: 34, step: 36, row: 26 };

  function rowCount() { return state.instrument === "piano" ? state.pianoHigh - state.pianoLow + 1 : DRUMS.length; }
  function rowPitch(row) { return state.instrument === "piano" ? state.pianoHigh - row : DRUMS[row][0]; }
  function rowName(row) {
    if (state.instrument === "drums") return DRUMS[row][1];
    const pitch = rowPitch(row);
    return `${PITCH_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
  }
  function quantizeTicks() {
    return Math.max(1, Number(els.quantize.value) * PPQ / STEPS_PER_BEAT);
  }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  function noteRow(note) {
    return state.instrument === "piano" ? state.pianoHigh - note.pitch : DRUMS.findIndex(([pitch]) => pitch === note.pitch);
  }

  function refreshPitchBounds() {
    let low = 48;
    let high = 71;
    for (const note of state.notes) {
      if (note.instrument === "piano") {
        low = Math.min(low, note.pitch);
        high = Math.max(high, note.pitch);
      }
    }
    state.pianoLow = low;
    state.pianoHigh = high;
  }

  function resizeCanvas() {
    const cssWidth = layout.label + state.bars * 16 * layout.step;
    const cssHeight = layout.top + rowCount() * layout.row;
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      1.5,
      16000 / cssWidth,
      16000 / cssHeight,
      Math.sqrt(8_000_000 / (cssWidth * cssHeight))
    );
    els.canvas.width = cssWidth * dpr;
    els.canvas.height = cssHeight * dpr;
    els.canvas.style.width = `${cssWidth}px`;
    els.canvas.style.height = `${cssHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function draw() {
    const width = layout.label + state.bars * 16 * layout.step;
    const height = layout.top + rowCount() * layout.row;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#191c1a";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#202421";
    ctx.fillRect(0, 0, width, layout.top);
    ctx.fillStyle = "#151816";
    ctx.fillRect(0, layout.top, layout.label, height - layout.top);

    for (let row = 0; row < rowCount(); row++) {
      const y = layout.top + row * layout.row;
      const pitch = rowPitch(row);
      const blackKey = state.instrument === "piano" && [1, 3, 6, 8, 10].includes(pitch % 12);
      ctx.fillStyle = state.instrument === "drums" ? (row % 2 ? "#191c1a" : "#1c201d") : (blackKey ? "#1b1e1c" : "#202421");
      ctx.fillRect(layout.label, y, width - layout.label, layout.row);
      ctx.fillStyle = blackKey ? "#111312" : "#e2e7df";
      ctx.fillRect(layout.label - 1, y + 1, 9, layout.row - 2);
      ctx.fillStyle = blackKey ? "#111312" : "#d1d6cf";
      ctx.font = "10px 'DM Sans', 'Noto Sans JP', sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(rowName(row), 13, y + layout.row / 2);
      ctx.strokeStyle = "#292e2a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(layout.label, y + layout.row + 0.5);
      ctx.lineTo(width, y + layout.row + 0.5);
      ctx.stroke();
    }

    const steps = state.bars * 16;
    for (let step = 0; step <= steps; step++) {
      const x = layout.label + step * layout.step + 0.5;
      const barLine = step % 16 === 0;
      const beatLine = step % 4 === 0;
      ctx.strokeStyle = barLine ? "#515c52" : beatLine ? "#3a413b" : "#282d29";
      ctx.lineWidth = barLine ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      if (step < steps && barLine) {
        ctx.fillStyle = "#98a194";
        ctx.font = "10px 'DM Mono', monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(String(step / 16 + 1).padStart(2, "0"), x + 7, layout.top / 2);
      }
    }

    state.notes.filter((note) => note.instrument === state.instrument).forEach((note) => {
      const row = noteRow(note);
      if (row < 0 || row >= rowCount()) return;
      const x = layout.label + note.start / (PPQ / STEPS_PER_BEAT) * layout.step + 2;
      const y = layout.top + row * layout.row + 3;
      const w = Math.max(5, note.duration / (PPQ / STEPS_PER_BEAT) * layout.step - 4);
      const h = layout.row - 6;
      const color = state.instrument === "piano" ? "#b9ed63" : "#f0a45f";
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();
      ctx.fillStyle = state.instrument === "piano" ? "#35451f" : "#593b22";
      ctx.fillRect(Math.max(x + 2, x + w - 4), y + 4, 2, h - 8);
    });

    if (state.playhead >= 0) {
      const x = layout.label + state.playhead / (PPQ / STEPS_PER_BEAT) * layout.step;
      ctx.fillStyle = "#c6f36a";
      ctx.globalAlpha = 0.72;
      ctx.fillRect(x - 1, layout.top, 2, height - layout.top);
      ctx.globalAlpha = 1;
    }
  }

  function updateStatus(text) {
    els.status.textContent = text;
    els.status.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { els.status.hidden = true; }, 3500);
  }

  function save() {
    window.clearTimeout(state.saveTimer);
    state.saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem("midi-roll-project", JSON.stringify({
          notes: state.notes, bars: state.bars, tempo: state.tempo
        }));
      } catch (error) {
        updateStatus(`自動保存に失敗しました: ${error.message}`);
      }
    }, 250);
  }

  function restore() {
    try {
      const saved = localStorage.getItem("midi-roll-project");
      if (!saved) return;
      const project = JSON.parse(saved);
      if (!Array.isArray(project.notes)) return;
      state.notes = project.notes.filter((note) =>
        Number.isFinite(note.pitch) && Number.isFinite(note.start) &&
        Number.isFinite(note.duration) && note.pitch >= 0 && note.pitch <= 127 &&
        note.start >= 0 && note.duration > 0 && ["piano", "drums"].includes(note.instrument)
      ).map((note) => ({ ...note, id: state.nextId++ }));
      refreshPitchBounds();
      state.bars = clamp(Number(project.bars) || 4, 1, 128);
      state.tempo = clamp(Number(project.tempo) || 120, 40, 240);
      els.tempo.value = state.tempo;
    } catch (error) {
      updateStatus(`保存データを読み込めません: ${error.message}`);
    }
  }

  function canvasPosition(event) {
    const rect = els.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function findNote(x, y) {
    const stepTicks = PPQ / STEPS_PER_BEAT;
    const time = (x - layout.label) / layout.step * stepTicks;
    const row = Math.floor((y - layout.top) / layout.row);
    return state.notes.find((note) => {
      if (note.instrument !== state.instrument || noteRow(note) !== row) return false;
      return time >= note.start && time <= note.start + note.duration;
    });
  }

  function pointerDown(event) {
    if (state.panMode) return;
    if (event.button !== undefined && event.button !== 0) return;
    const { x, y } = canvasPosition(event);
    if (y < layout.top || x < layout.label) return;
    const found = findNote(x, y);
    const stepTicks = quantizeTicks();
    if (found) {
      const positionTicks = (x - layout.label) / layout.step * (PPQ / STEPS_PER_BEAT);
      const edge = found.start + found.duration - positionTicks < stepTicks * 0.45;
      state.dragging = {
        note: found, mode: edge ? "resize" : "move",
        pointerX: x, pointerY: y, start: found.start, duration: found.duration,
        row: noteRow(found), moved: false
      };
      els.canvas.setPointerCapture(event.pointerId);
      return;
    }
    const rawStep = Math.max(0, (x - layout.label) / layout.step);
    const start = Math.round(rawStep * (PPQ / STEPS_PER_BEAT) / stepTicks) * stepTicks;
    const row = clamp(Math.floor((y - layout.top) / layout.row), 0, rowCount() - 1);
    const note = {
      id: state.nextId++, instrument: state.instrument, pitch: rowPitch(row),
      start, duration: stepTicks
    };
    state.notes.push(note);
    state.dragging = { note, mode: "new", pointerX: x, pointerY: y, start, duration: stepTicks, row, moved: false };
    els.canvas.setPointerCapture(event.pointerId);
    draw();
  }

  function pointerMove(event) {
    const drag = state.dragging;
    if (!drag) return;
    const { x, y } = canvasPosition(event);
    const stepTicks = quantizeTicks();
    const dx = (x - drag.pointerX) / layout.step * (PPQ / STEPS_PER_BEAT);
    const dy = Math.round((y - drag.pointerY) / layout.row);
    if (Math.abs(dx) > 2 || Math.abs(dy) > 0) drag.moved = true;
    if (drag.mode === "resize") {
      drag.note.duration = Math.max(stepTicks, Math.round((drag.duration + dx) / stepTicks) * stepTicks);
    } else if (drag.mode === "move") {
      drag.note.start = Math.max(0, Math.round((drag.start + dx) / stepTicks) * stepTicks);
      const row = clamp(drag.row + dy, 0, rowCount() - 1);
      drag.note.pitch = rowPitch(row);
    } else if (drag.mode === "new" && drag.moved) {
      const duration = Math.round(Math.abs(dx) / stepTicks) * stepTicks;
      if (duration >= stepTicks) {
        drag.note.start = Math.max(0, drag.start + Math.min(0, Math.round(dx / stepTicks) * stepTicks));
        drag.note.duration = duration;
      }
    }
    draw();
  }

  function pointerUp() {
    if (!state.dragging) return;
    state.dragging = null;
    const lastNote = state.notes.reduce((end, note) => Math.max(end, note.start + note.duration), 0);
    state.bars = Math.max(state.bars, Math.min(128, Math.ceil(lastNote / (PPQ * 4))));
    resizeCanvas();
    save();
  }

  function setInstrument(instrument) {
    state.instrument = instrument;
    document.querySelectorAll(".instrument-button").forEach((button) => {
      const active = button.dataset.instrument === instrument;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    els.trackLabel.firstChild.textContent = instrument === "piano" ? "KEYS " : "DRUMS ";
    resizeCanvas();
  }

  function applyQuantize() {
    const stepTicks = quantizeTicks();
    for (const note of state.notes) {
      note.start = Math.max(0, Math.round(note.start / stepTicks) * stepTicks);
      note.duration = Math.max(stepTicks, Math.round(note.duration / stepTicks) * stepTicks);
    }
    const lastNote = state.notes.reduce((end, note) => Math.max(end, note.start + note.duration), 0);
    state.bars = Math.max(state.bars, Math.min(128, Math.ceil(lastNote / (PPQ * 4))));
    resizeCanvas();
    save();
    updateStatus("すべてのノートをクオンタイズしました");
  }

  function stopPlayback() {
    state.timers.forEach((timer) => window.clearTimeout(timer));
    state.timers = [];
    if (state.audio) {
      state.audio.close().catch((error) => updateStatus(`音声を停止できません: ${error.message}`));
      state.audio = null;
    }
    state.playhead = -1;
    els.play.textContent = "▶";
    els.play.setAttribute("aria-label", "再生");
    draw();
  }

  function playNote(audio, note, at) {
    const frequency = 440 * 2 ** ((note.pitch - 69) / 12);
    if (note.instrument === "drums") {
      const length = 0.12;
      const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * length), audio.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
      const source = audio.createBufferSource();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      source.buffer = buffer;
      filter.type = note.pitch === 35 || note.pitch === 36 ? "lowpass" : "highpass";
      filter.frequency.value = note.pitch === 35 || note.pitch === 36 ? 150 : 6000;
      gain.gain.setValueAtTime(0.35, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      source.connect(filter).connect(gain).connect(audio.destination);
      source.start(at);
      source.stop(at + length);
      return;
    }
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.18, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.08, note.duration / PPQ * 60 / state.tempo));
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + Math.max(0.1, note.duration / PPQ * 60 / state.tempo) + 0.02);
  }

  async function togglePlayback() {
    if (state.audio) { stopPlayback(); return; }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) { updateStatus("このブラウザーでは音声を再生できません"); return; }
    try {
      state.audio = new AudioContext();
      await state.audio.resume();
      const tempo = clamp(Number(els.tempo.value) || 120, 40, 240);
      state.tempo = tempo;
      const beatSeconds = 60 / tempo;
      const duration = state.bars * 4 * beatSeconds;
      const origin = state.audio.currentTime + 0.06;
      const notes = state.notes.filter((note) => note.start < state.bars * 4 * PPQ);
      notes.forEach((note) => {
        const at = origin + note.start / PPQ * beatSeconds;
        if (at < state.audio.currentTime + duration + 0.2) playNote(state.audio, note, at);
      });
      const refresh = () => {
        if (!state.audio) return;
        const elapsed = state.audio.currentTime - origin;
        state.playhead = Math.max(0, elapsed / beatSeconds * STEPS_PER_BEAT);
        draw();
        if (elapsed < duration) state.timers.push(window.setTimeout(refresh, 40));
        else stopPlayback();
      };
      els.play.textContent = "Ⅱ";
      els.play.setAttribute("aria-label", "一時停止");
      updateStatus("再生中");
      refresh();
    } catch (error) {
      stopPlayback();
      updateStatus(`再生できません: ${error.message}`);
    }
  }

  function encodeVariable(value) {
    let buffer = value & 0x7f;
    while ((value >>= 7)) buffer = (buffer << 8) | ((value & 0x7f) | 0x80);
    const bytes = [];
    while (true) {
      bytes.push(buffer & 0xff);
      if (buffer & 0x80) buffer >>= 8;
      else break;
    }
    return bytes;
  }

  function ascii(text) { return Array.from(text, (character) => character.charCodeAt(0)); }
  function u16(value) { return [(value >> 8) & 0xff, value & 0xff]; }
  function u32(value) { return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]; }
  function makeChunk(type, data) { return [...ascii(type), ...u32(data.length), ...data]; }

  function trackData(events) {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const bytes = [];
    let previous = 0;
    for (const event of events) {
      bytes.push(...encodeVariable(Math.max(0, event.tick - previous)), ...event.data);
      previous = event.tick;
    }
    bytes.push(0, 0xff, 0x2f, 0);
    return bytes;
  }

  function exportMidi() {
    const tempo = clamp(Number(els.tempo.value) || 120, 40, 240);
    state.tempo = tempo;
    const micros = Math.round(60_000_000 / tempo);
    const tempoTrack = trackData([
      { tick: 0, order: 0, data: [0xff, 0x51, 0x03, (micros >> 16) & 0xff, (micros >> 8) & 0xff, micros & 0xff] }
    ]);
    const instrumentTracks = ["piano", "drums"].map((instrument) => {
      const channel = instrument === "drums" ? 9 : 0;
      const events = [{ tick: 0, order: 0, data: [0xc0 | channel, instrument === "drums" ? 0 : 0] }];
      state.notes.filter((note) => note.instrument === instrument).forEach((note) => {
        const pitch = clamp(Math.round(note.pitch), 0, 127);
        const start = Math.max(0, Math.round(note.start));
        const end = start + Math.max(1, Math.round(note.duration));
        events.push(
          { tick: start, order: 2, data: [0x90 | channel, pitch, 100] },
          { tick: end, order: 1, data: [0x80 | channel, pitch, 0] }
        );
      });
      return makeChunk("MTrk", trackData(events));
    });
    const file = new Uint8Array([
      ...ascii("MThd"), ...u32(6), ...u16(1), ...u16(3), ...u16(PPQ),
      ...makeChunk("MTrk", tempoTrack), ...instrumentTracks.flat()
    ]);
    const url = URL.createObjectURL(new Blob([file], { type: "audio/midi" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "midi-roll.mid";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    save();
    updateStatus("標準MIDIを書き出しました");
  }

  function readVariable(bytes, cursor) {
    let value = 0;
    for (let count = 0; count < 4; count++) {
      if (cursor.index >= bytes.length) throw new Error("MIDIデータが途中で終わっています");
      const byte = bytes[cursor.index++];
      value = (value << 7) | (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
    throw new Error("不正な可変長データです");
  }

  function parseMidi(buffer) {
    const bytes = new Uint8Array(buffer);
    const cursor = { index: 0 };
    const readU32 = () => {
      if (cursor.index + 4 > bytes.length) throw new Error("MIDIヘッダーが壊れています");
      const value = new DataView(bytes.buffer, bytes.byteOffset + cursor.index, 4).getUint32(0);
      cursor.index += 4;
      return value;
    };
    const expect = (text) => {
      for (const character of text) {
        if (cursor.index >= bytes.length || bytes[cursor.index++] !== character.charCodeAt(0)) throw new Error("有効なSMFファイルではありません");
      }
    };
    expect("MThd");
    const headerLength = readU32();
    if (headerLength < 6 || cursor.index + headerLength > bytes.length) throw new Error("MIDIヘッダーが壊れています");
    const header = new DataView(bytes.buffer, bytes.byteOffset + cursor.index, headerLength);
    const format = header.getUint16(0);
    const trackCount = header.getUint16(2);
    const division = header.getUint16(4);
    cursor.index += headerLength;
    if (format > 1 || division & 0x8000 || division === 0) throw new Error("このMIDI形式には対応していません（SMF形式0／1、PPQ形式を選択してください）");
    const ratio = PPQ / division;
    const imported = [];
    let maxTick = 0;

    for (let track = 0; track < trackCount; track++) {
      expect("MTrk");
      const length = readU32();
      const end = cursor.index + length;
      if (end > bytes.length) throw new Error("MIDIトラックが途中で終わっています");
      let tick = 0;
      let running = 0;
      const active = new Map();
      const trackBytes = bytes.subarray(cursor.index, end);
      const tc = { index: 0 };
      while (tc.index < trackBytes.length) {
        tick += readVariable(trackBytes, tc);
        let status = trackBytes[tc.index++];
        if (status < 0x80) {
          if (!running) throw new Error("MIDIのランニングステータスが不正です");
          tc.index--;
          status = running;
        } else if (status < 0xf0) running = status;
        if (status === 0xff) {
          if (tc.index >= trackBytes.length) throw new Error("MIDIイベントが壊れています");
          const type = trackBytes[tc.index++];
          const size = readVariable(trackBytes, tc);
          if (tc.index + size > trackBytes.length) throw new Error("MIDIメタイベントが壊れています");
          if (type === 0x51 && size === 3) {
            const micros = (trackBytes[tc.index] << 16) | (trackBytes[tc.index + 1] << 8) | trackBytes[tc.index + 2];
            if (micros > 0) state.tempo = clamp(Math.round(60_000_000 / micros), 40, 240);
          }
          tc.index += size;
          if (type === 0x2f) break;
          continue;
        }
        if (status === 0xf0 || status === 0xf7) {
          const size = readVariable(trackBytes, tc);
          tc.index += size;
          if (tc.index > trackBytes.length) throw new Error("MIDIシステムイベントが壊れています");
          continue;
        }
        if (status >= 0xf0) throw new Error("このMIDIシステムイベントには対応していません");
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        const dataLength = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
        if (tc.index + dataLength > trackBytes.length) throw new Error("MIDIノートイベントが途中で終わっています");
        const data1 = trackBytes[tc.index++];
        const data2 = kind === 0xc0 || kind === 0xd0 ? 0 : trackBytes[tc.index++];
        if (data1 > 127 || data2 > 127) throw new Error("MIDIノートデータが不正です");
        const key = `${channel}:${data1}`;
        if (kind === 0x90 && data2 > 0) {
          if (!active.has(key)) active.set(key, []);
          active.get(key).push({ tick, velocity: data2 });
        } else if (kind === 0x80 || (kind === 0x90 && data2 === 0)) {
          const starts = active.get(key);
          if (starts && starts.length) {
            const onset = starts.shift();
            const instrument = channel === 9 ? "drums" : "piano";
            imported.push({
              id: state.nextId++, instrument, pitch: data1,
              start: Math.max(0, Math.round(onset.tick * ratio)),
              duration: Math.max(PPQ / STEPS_PER_BEAT, Math.round((tick - onset.tick) * ratio))
            });
          }
        }
      }
      for (const [key, starts] of active) {
        const [channel, pitch] = key.split(":").map(Number);
        for (const onset of starts) {
          imported.push({
            id: state.nextId++, instrument: channel === 9 ? "drums" : "piano", pitch,
            start: Math.round(onset.tick * ratio),
            duration: Math.max(PPQ / STEPS_PER_BEAT, Math.round((tick - onset.tick) * ratio))
          });
        }
      }
      maxTick = Math.max(maxTick, Math.round(tick * ratio));
      cursor.index = end;
    }
    if (imported.length > 10000) throw new Error("ノート数が多すぎるMIDIファイルです");
    state.notes = imported;
    refreshPitchBounds();
    state.bars = clamp(Math.max(1, Math.ceil(maxTick / (PPQ * 4))), 1, 128);
    els.tempo.value = state.tempo;
    resizeCanvas();
    save();
    updateStatus(`${imported.length} 個のノートを読み込みました`);
  }

  document.querySelectorAll(".instrument-button").forEach((button) => {
    button.addEventListener("click", () => setInstrument(button.dataset.instrument));
  });
  els.canvas.addEventListener("pointerdown", pointerDown);
  els.canvas.addEventListener("pointermove", pointerMove);
  els.canvas.addEventListener("pointerup", pointerUp);
  els.canvas.addEventListener("pointercancel", pointerUp);
  els.play.addEventListener("click", togglePlayback);
  document.querySelector("#stop-button").addEventListener("click", stopPlayback);
  document.querySelector("#add-bar").addEventListener("click", () => {
    if (state.bars < 128) { state.bars++; resizeCanvas(); save(); }
  });
  document.querySelector("#apply-quantize").addEventListener("click", applyQuantize);
  document.querySelector("#pan-mode").addEventListener("click", (event) => {
    state.panMode = !state.panMode;
    els.canvas.classList.toggle("pan-mode", state.panMode);
    event.currentTarget.setAttribute("aria-pressed", String(state.panMode));
  });
  document.querySelector("#import-button").addEventListener("click", () => els.file.click());
  document.querySelector("#export-button").addEventListener("click", exportMidi);
  els.file.addEventListener("change", async () => {
    const file = els.file.files && els.file.files[0];
    if (!file) return;
    try {
      parseMidi(await file.arrayBuffer());
    } catch (error) {
      updateStatus(`読み込めません: ${error.message}`);
    } finally {
      els.file.value = "";
    }
  });
  els.tempo.addEventListener("change", () => {
    state.tempo = clamp(Number(els.tempo.value) || 120, 40, 240);
    els.tempo.value = state.tempo;
    save();
  });
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("beforeunload", stopPlayback);

  restore();
  setInstrument("piano");
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      updateStatus(`オフライン保存を有効にできません: ${error.message}`);
    });
  }
})();
