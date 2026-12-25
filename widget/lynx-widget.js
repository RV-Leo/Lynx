/*!
 * Lynx Widget Embebible v2.0 (Independiente, sin dependencias)
 * Instalación:
 *   <script src="https://TU-API/widget.js" data-key="CLAVE_PUBLICA"></script>
 */
(function () {
  if (window.__LYNX_WIDGET_LOADED__) return;
  window.__LYNX_WIDGET_LOADED__ = true;

  var script = document.currentScript || document.querySelector('script[data-key]');
  if (!script) return;

  var publicKey = script.getAttribute("data-key") || "";
  if (!publicKey) return;

  var scriptUrl = script.getAttribute("src") || "";
  var apiBase = script.getAttribute("data-api") || "";
  if (!apiBase && scriptUrl) {
    try {
      var parsed = new URL(scriptUrl, window.location.href);
      apiBase = parsed.origin;
    } catch (_e) {
      apiBase = window.location.origin;
    }
  }
  apiBase = (apiBase || "http://localhost:3001").replace(/\/+$/, "");

  var sessionKey = "lynx_widget_session_" + publicKey;
  var sessionId = localStorage.getItem(sessionKey);
  if (!sessionId) {
    sessionId = "wg-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(sessionKey, sessionId);
  }

  var state = {
    open: false,
    loading: false,
    config: {
      assistantName: "Asistente Lynx",
      businessName: "Demostración",
      welcomeMessage: "¡Hola! ¿En qué puedo ayudarte hoy?",
      primaryColor: "#0F766E",
      secondaryColor: "#F59E0B",
      backgroundColor: "#F8FAFC",
      mode: "demo",
    },
    messages: [],
  };

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderSafeMarkdown(raw) {
    var escaped = escapeHtml(raw);
    escaped = escaped.replace(/`([^`]+)`/g, '<code class="lw-code">$1</code>');
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    escaped = escaped.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    escaped = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    var lines = escaped.split(/\r?\n/);
    var out = [];
    var inList = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (/^[-*]\s+/.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push("<li>" + line.replace(/^[-*]\s+/, "") + "</li>");
      } else {
        if (inList) {
          out.push("</ul>");
          inList = false;
        }
        if (line) out.push("<p>" + line + "</p>");
      }
    }
    if (inList) out.push("</ul>");
    return out.join("");
  }

  var host = document.createElement("div");
  host.id = "lynx-widget-root";
  document.body.appendChild(host);
  var shadow = host.attachShadow({ mode: "open" });

  function render() {
    var c = state.config;
    var style = document.createElement("style");
    style.textContent = [
      ":host { all: initial; font-family: system-ui, -apple-system, sans-serif; }",
      ".lw-bubble { position: fixed; right: 20px; bottom: 20px; z-index: 999999; width: 58px; height: 58px; border-radius: 999px; border: none; cursor: pointer; background: " + c.primaryColor + "; color: #fff; box-shadow: 0 12px 30px rgba(0,0,0,.22); display: flex; align-items: center; justify-content: center; font-size: 24px; transition: transform .15s ease; }",
      ".lw-bubble:hover { transform: scale(1.06); }",
      ".lw-panel { position: fixed; right: 20px; bottom: 88px; z-index: 999999; width: min(370px, calc(100vw - 28px)); height: min(540px, calc(100vh - 110px)); background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; box-shadow: 0 24px 60px rgba(15,23,42,.22); display: flex; flex-direction: column; overflow: hidden; }",
      ".lw-header { background: " + c.primaryColor + "; color: #fff; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; }",
      ".lw-title { font-size: 14px; font-weight: 700; margin: 0; }",
      ".lw-sub { font-size: 11px; opacity: .88; margin-top: 2px; }",
      ".lw-icon-btn { background: rgba(255,255,255,.16); border: none; color: #fff; border-radius: 8px; width: 28px; height: 28px; cursor: pointer; font-size: 14px; }",
      ".lw-badge { background: " + c.secondaryColor + "; color: #111827; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 99px; }",
      ".lw-messages { flex: 1; overflow-y: auto; padding: 14px; background: " + c.backgroundColor + "; display: flex; flex-direction: column; gap: 10px; }",
      ".lw-msg { max-width: 86%; padding: 9px 12px; border-radius: 14px; font-size: 13px; line-height: 1.45; word-wrap: break-word; }",
      ".lw-msg p { margin: 0 0 6px; } .lw-msg p:last-child { margin: 0; }",
      ".lw-msg ul { margin: 4px 0; padding-left: 18px; }",
      ".lw-code { background: rgba(15,23,42,.08); padding: 1px 4px; border-radius: 4px; font-family: monospace; font-size: 12px; }",
      ".lw-user { align-self: flex-end; background: " + c.primaryColor + "; color: #fff; border-bottom-right-radius: 4px; }",
      ".lw-bot { align-self: flex-start; background: #fff; color: #1e293b; border: 1px solid #e2e8f0; border-bottom-left-radius: 4px; }",
      ".lw-sources { margin-top: 6px; padding-top: 6px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #475569; }",
      ".lw-confirm { margin-top: 8px; background: #fef3c7; border: 1px solid #f59e0b; border-radius: 10px; padding: 8px; display: flex; gap: 6px; flex-wrap: wrap; }",
      ".lw-btn-ok { background: " + c.primaryColor + "; color: #fff; border: none; border-radius: 8px; padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer; }",
      ".lw-btn-cancel { background: #fff; color: #475569; border: 1px solid #cbd5e1; border-radius: 8px; padding: 5px 10px; font-size: 12px; cursor: pointer; }",
      ".lw-quick { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 10px; background: " + c.backgroundColor + "; }",
      ".lw-chip { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 99px; font-size: 11px; padding: 4px 10px; cursor: pointer; }",
      ".lw-form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e2e8f0; background: #fff; }",
      ".lw-input { flex: 1; border: 1px solid #cbd5e1; border-radius: 10px; padding: 8px 11px; font-size: 13px; outline: none; }",
      ".lw-input:focus { border-color: " + c.primaryColor + "; }",
      ".lw-send { background: " + c.primaryColor + "; color: #fff; border: none; border-radius: 10px; padding: 0 14px; font-size: 13px; font-weight: 600; cursor: pointer; }",
      ".lw-send:disabled { opacity: .5; cursor: not-allowed; }",
      ".lw-foot { font-size: 10px; text-align: center; color: #64748b; background: #f1f5f9; padding: 4px 8px; }",
    ].join("\n");

    shadow.innerHTML = "";
    shadow.appendChild(style);

    var bubble = document.createElement("button");
    bubble.className = "lw-bubble";
    bubble.setAttribute("aria-label", state.open ? "Cerrar chat" : "Abrir chat de soporte");
    bubble.textContent = state.open ? "✕" : "💬";
    bubble.onclick = function () {
      state.open = !state.open;
      render();
    };
    shadow.appendChild(bubble);

    if (!state.open) return;

    var panel = document.createElement("div");
    panel.className = "lw-panel";

    var header = document.createElement("div");
    header.className = "lw-header";
    header.innerHTML =
      '<div><div class="lw-title">' + escapeHtml(c.assistantName) +
      '</div><div class="lw-sub">' + escapeHtml(c.businessName) +
      ' · <span class="lw-badge">' + (c.mode === "llm" ? "IA activa" : "Modo demo") + "</span></div></div>";
    var closeBtn = document.createElement("button");
    closeBtn.className = "lw-icon-btn";
    closeBtn.textContent = "—";
    closeBtn.onclick = function () {
      state.open = false;
      render();
    };
    header.appendChild(closeBtn);
    panel.appendChild(header);

    var list = document.createElement("div");
    list.className = "lw-messages";
    state.messages.forEach(function (msg, idx) {
      var el = document.createElement("div");
      el.className = "lw-msg " + (msg.role === "user" ? "lw-user" : "lw-bot");
      if (msg.role === "user") {
        el.textContent = msg.content;
      } else {
        el.innerHTML = renderSafeMarkdown(msg.content);
        if (msg.sources && msg.sources.length) {
          var srcDiv = document.createElement("div");
          srcDiv.className = "lw-sources";
          srcDiv.textContent = msg.sources
            .slice(0, 3)
            .map(function (s) {
              return "Fuente: " + s.document_title + ", pág. " + (s.page_number || 1);
            })
            .join(" · ");
          el.appendChild(srcDiv);
        }
        if (msg.pendingConfirmation && !msg.confirmationHandled) {
          var box = document.createElement("div");
          box.className = "lw-confirm";
          var okBtn = document.createElement("button");
          okBtn.className = "lw-btn-ok";
          okBtn.textContent = "Confirmar acción";
          okBtn.onclick = function () {
            confirmPendingAction(idx, msg.pendingConfirmation);
          };
          var cancelBtn = document.createElement("button");
          cancelBtn.className = "lw-btn-cancel";
          cancelBtn.textContent = "Cancelar";
          cancelBtn.onclick = function () {
            msg.confirmationHandled = true;
            state.messages.push({ role: "assistant", content: "Acción cancelada. No se realizó ningún cambio." });
            render();
          };
          box.appendChild(okBtn);
          box.appendChild(cancelBtn);
          el.appendChild(box);
        }
      }
      list.appendChild(el);
    });
    if (state.loading) {
      var wait = document.createElement("div");
      wait.className = "lw-msg lw-bot";
      wait.textContent = "Escribiendo respuesta...";
      list.appendChild(wait);
    }
    panel.appendChild(list);

    if (state.messages.length <= 1) {
      var quick = document.createElement("div");
      quick.className = "lw-quick";
      ["¿Cuál es el plazo de devolución?", "¿Estado de LYX-1001?", "¿Tienen garantía?"].forEach(function (q) {
        var chip = document.createElement("button");
        chip.type = "button";
        chip.className = "lw-chip";
        chip.textContent = q;
        chip.onclick = function () {
          sendMessage(q);
        };
        quick.appendChild(chip);
      });
      panel.appendChild(quick);
    }

    var form = document.createElement("form");
    form.className = "lw-form";
    var input = document.createElement("input");
    input.className = "lw-input";
    input.placeholder = "Escribe tu consulta...";
    input.maxLength = 600;
    var sendBtn = document.createElement("button");
    sendBtn.type = "submit";
    sendBtn.className = "lw-send";
    sendBtn.disabled = state.loading;
    sendBtn.textContent = "Enviar";
    form.onsubmit = function (e) {
      e.preventDefault();
      var txt = input.value.trim();
      if (txt) sendMessage(txt);
    };
    form.appendChild(input);
    form.appendChild(sendBtn);
    panel.appendChild(form);

    var foot = document.createElement("div");
    foot.className = "lw-foot";
    foot.textContent = "Asistente de demostración · Lynx Platform";
    panel.appendChild(foot);

    shadow.appendChild(panel);
    list.scrollTop = list.scrollHeight;
  }

  function appendStreamingMessage(payload) {
    var botMsg = { role: "assistant", content: "", sources: [], pendingConfirmation: null };
    state.messages.push(botMsg);
    state.loading = false;
    render();

    return fetch(apiBase + "/api/widget/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lynx-Key": publicKey },
      body: JSON.stringify(payload),
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (err) {
          throw new Error(err.message || "No se pudo procesar tu mensaje.");
        });
      }
      if (!res.body || !res.body.getReader) {
        return res.json().then(function (data) {
          botMsg.content = data.answer || "";
          botMsg.sources = data.sources || [];
          botMsg.pendingConfirmation = data.pending_confirmation || null;
          render();
        });
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder("utf-8");
      var buffer = "";
      function readNext() {
        return reader.read().then(function (chunk) {
          if (chunk.done) return;
          buffer += decoder.decode(chunk.value, { stream: true });
          var events = buffer.split("\n\n");
          buffer = events.pop() || "";
          events.forEach(function (ev) {
            var evType = "message";
            var dataLine = "";
            ev.split("\n").forEach(function (line) {
              if (line.indexOf("event:") === 0) evType = line.slice(6).trim();
              if (line.indexOf("data:") === 0) dataLine += line.slice(5).trim();
            });
            if (!dataLine) return;
            try {
              var parsed = JSON.parse(dataLine);
              if (evType === "delta" && parsed.text) {
                botMsg.content += parsed.text;
                render();
              } else if (evType === "done") {
                botMsg.content = parsed.answer || botMsg.content;
                botMsg.sources = parsed.sources || [];
                botMsg.pendingConfirmation = parsed.pending_confirmation || null;
                render();
              }
            } catch (_e) {}
          });
          return readNext();
        });
      }
      return readNext();
    }).catch(function (err) {
      botMsg.content = "Lo siento, ocurrió un inconveniente: " + (err.message || "inténtalo en unos segundos.");
      render();
    });
  }

  function sendMessage(text) {
    if (state.loading) return;
    state.messages.push({ role: "user", content: text });
    state.loading = true;
    render();
    appendStreamingMessage({
      message: text,
      sessionId: sessionId,
    });
  }

  function confirmPendingAction(msgIndex, action) {
    if (state.messages[msgIndex]) {
      state.messages[msgIndex].confirmationHandled = true;
    }
    state.messages.push({ role: "user", content: "Confirmo la acción solicitada." });
    state.loading = true;
    render();
    appendStreamingMessage({
      message: "Confirmación de acción",
      sessionId: sessionId,
      confirmAction: action,
    });
  }

  function loadConfig() {
    fetch(apiBase + "/api/widget/config?key=" + encodeURIComponent(publicKey))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (cfg) {
          state.config = Object.assign({}, state.config, cfg);
        }
        state.messages = [{ role: "assistant", content: state.config.welcomeMessage }];
        render();
      })
      .catch(function () {
        state.messages = [{ role: "assistant", content: state.config.welcomeMessage }];
        render();
      });
  }

  loadConfig();
})();
