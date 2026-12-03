import type { EstadoProveedores } from "./proveedor-ia.js";
import type { ClasificacionEtapa, AnalisisCicloVidaMedida } from "./legal-analysis.js";
import { construirResumenRapido, fechaLegible, juezNegoAbandono, type Tono } from "./resumen-rapido.js";
import { esHito, fechaDe, juzgadoCorto, notasDeMemoria, ordenarRecientesPrimero } from "./cronologia.js";

// A2: escape de valores de usuario antes de interpolar en el HTML del dashboard.
// `causa` llega via query string (/?causa=...) y normalizarNumeroCausa devuelve
// el input tal cual si no tiene 13-16 digitos, asi que un payload XSS llega
// intacto al servidor: hay que escaparlo en atributos, texto y contexto JS.
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Para interpolar un string dentro de un bloque <script> del HTML: JSON.stringify
// produce un literal JS valido, y ademas se neutraliza `<` como \u003c para que
// un valor con `</script>` no pueda cerrar el bloque script del dashboard.
function jsString(value: unknown): string {
  return JSON.stringify(String(value ?? "")).replace(/</g, "\\u003c");
}

export function generarDashboardHTML(datos: any, esLote: boolean = false, resultadosLote: any[] = [], proveedoresIA: EstadoProveedores = { openai: true, deepseek: false }): string {
  const causa = datos?.causa || "";
  const resumenIA = datos?.resumen_ejecutivo_ia || "No se ha realizado análisis aún.";
  // Si hay datos y proveedor, se ofrece un resumen bajo demanda.
  const resumenPendiente = datos?.resumen_pendiente === true;
  const total = datos?.total_actuaciones || 0;
  const datosIncompletos = datos?.datos_incompletos === true;
  // SATJE no respondio: no hay expediente que mostrar (antes se pintaba vacio como "sin datos").
  const faltaPrincipal = (Array.isArray(datos?.errores_parciales) ? datos.errores_parciales : [])
    .some((e: any) => ["SATJE_INCOMPLETE_RESPONSE", "FALTA_JUZGADO_PRINCIPAL"].includes(String(e?.code)));
  const satjeSinRespuesta = Boolean(datos?.backendError) && !(Number(datos?.total_actuaciones) > 0);
  const fechaIngresoCausa: string | null = datos?.fecha_ingreso || null;
  const mostrarValorDemanda = Boolean(causa) && Number(datos?.total_actuaciones) > 0;
  const medidasCount = datos?.resumen_indicadores?.medidas_cautelares_count || 0;
  const resolucionesCount = datos?.resumen_indicadores?.resoluciones_count || 0;
  const actuaciones = ordenarRecientesPrimero(datos?.actuaciones_recientes || []);
  const notasMemoria = notasDeMemoria(datos?.memoria_nota);
  const juzgadosCrono = Array.from(new Set(actuaciones.map((a: any) => juzgadoCorto(a?.nombreJudicatura)))) as string[];
  const VISIBLES_CRONO = 15;
  const vectorDbStatus = datos?.vector_db_status || { activo: false, precedentes: [] };
  // La indexacion en Upstash sigue ocurriendo por detras (la usa el chat); la
  // tarjeta es informacion tecnica y solo se muestra si se pide expresamente.
  const mostrarPanelRag = datos?.mostrar_panel_rag === true;

  const poseeSentencia = datos?.analisis_dashboard?.posee_sentencia ?? false;
  const fechaSentencia = datos?.analisis_dashboard?.fecha_sentencia || null;

  // Audiencia convocada: se ofrece preparar la guia que la abogada lleva.
  const hayAudiencia = actuaciones.some((a: any) => /CONVOCATORIA AUDIENCIA|SE CONVOCA A AUDIENCIA/i.test(`${a?.tipo ?? ""} ${a?.actividad ?? ""}`));
  const etapa: ClasificacionEtapa = datos?.clasificacion_etapa || {
    etapaGeneral: "SIN INFO",
    etapaEspecifica: "SIN INFO",
    codigoEtapa: "00",
    explicacion: "Sin datos"
  };

  const cautelar: AnalisisCicloVidaMedida = datos?.ciclo_vida_medida || {
    medidaDetectada: false,
    tipoMedida: "MEDIDA CAUTELAR",
    institucionEjecutora: "REGISTRO DE LA PROPIEDAD / MERCANTIL",
    estadoCicloVida: "INSCRIPCION_NO_CONFIRMADA",
    fechaOrdenJudicial: null,
    fechaOficio: null,
    fechaInscripcion: null,
    fechaActuacionSatje: null,
    fechaLevantamiento: null,
    numeroInscripcion: null,
    numeroRepertorio: null,
    confianza: "BAJA",
    evidenciaTextual: "Sin registro",
    observacion: "Sin datos",
    recomendacionEstrategica: "Sin datos",
    fuente: { tipoActuacion: "N/A" }
  };

  const estadoBadgeClass: Record<string, string> = {
    INSCRIPCION_CONFIRMADA: "success",
    ORDENADA: "warning",
    OFICIADA: "warning",
    INSCRIPCION_NO_CONFIRMADA: "warning",
    LEVANTADA: "success"
  };

  const estadoTextos: Record<string, string> = {
    INSCRIPCION_CONFIRMADA: "✅ INSCRITA",
    ORDENADA: "⚠️ ORDENADA",
    OFICIADA: "📨 OFICIADA",
    INSCRIPCION_NO_CONFIRMADA: "⚠️ NO CONFIRMADA",
    LEVANTADA: "🟢 LEVANTADA"
  };

  const abandono = datos?.alerta_abandono || {
    etiqueta: '🟢 Vigilancia / Normal',
    badgeClass: 'success',
    diasRestantes: 180,
    porcentajeGauge: 100,
    fechaUltimaActuacion: 'N/A',
    fechaReferencialAbandono: 'N/A',
    explicacion: 'Sin análisis',
    esDeprecatorio: false
  };

  const resumenRapido = construirResumenRapido({ etapa, poseeSentencia, fechaSentencia, cautelar, abandono });
  const claseTono: Record<Tono, string> = { favor: "success", curso: "warning", revisar: "orange", riesgo: "danger", neutral: "muted" };
  const colorTono: Record<Tono, string> = { favor: "var(--success)", curso: "var(--warning)", revisar: "#fb923c", riesgo: "var(--danger)", neutral: "var(--text-muted)" };
  const filaAbandono = resumenRapido.filas.find((f) => f.tema === "Abandono");
  const tonoAbandono: Tono = filaAbandono?.tono || "neutral";
  const etiquetaAbandono = juezNegoAbandono(abandono) && Number(abandono.diasRestantes) <= 0
    ? "🟠 Revisar: el juez ya negó un abandono"
    : String(abandono.etiqueta || "");

  const resumenHTML = escapeHtml(resumenIA)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n\n/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Agente SATJE Ecuador — Executive Legal Dashboard Pro</title>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
  <script>
    // FUNCIÓN GLOBAL DE CAMBIO DE PESTAÑAS (INSTANTÁNEA EN HEAD)
    window.selectTab = function(tabName) {
      var TABS = [
        { key: 'individual', contentId: 'tab-individual', btnId: 'tabBtnIndividual' },
        { key: 'lote', contentId: 'tab-lote', btnId: 'tabBtnLote' },
        { key: 'supervisor', contentId: 'tab-supervisor', btnId: 'tabBtnSupervisor' },
      ];
      TABS.forEach(function(t) {
        var content = document.getElementById(t.contentId);
        var btn = document.getElementById(t.btnId);
        var isActive = t.key === tabName;
        if (content) content.style.cssText = isActive ? 'display: block !important;' : 'display: none !important;';
        if (btn) { if (isActive) btn.classList.add('active'); else btn.classList.remove('active'); }
      });
    };

    // FUNCIONES DEL WIDGET DE CHAT FLOTANTE (WINDOW SCOPE - COMPUTED STYLE CHECK)
    window.toggleChat = function() {
      var panel = document.getElementById('chatWidget');
      if (panel) {
        var currentDisplay = window.getComputedStyle(panel).display;
        if (currentDisplay === 'flex') {
          panel.style.setProperty('display', 'none', 'important');
        } else {
          panel.style.setProperty('display', 'flex', 'important');
          var input = document.getElementById('chatInputText');
          if (input) input.focus();
        }
      }
    };

    window.prepararChat = function(texto) {
      var panel = document.getElementById('chatWidget');
      if (panel && window.getComputedStyle(panel).display !== 'flex') window.toggleChat();
      var input = document.getElementById('chatInputText');
      if (input) { input.value = texto; input.focus(); }
    };

    window.filtrarCrono = function(boton) {
      var filtro = boton.getAttribute('data-filtro') || 'todas';
      document.querySelectorAll('.crono-chip').forEach(function(b) { b.setAttribute('aria-pressed', b === boton ? 'true' : 'false'); });
      var mas = document.getElementById('cronoMas');
      document.querySelectorAll('#cronoLista .crono-item').forEach(function(li) {
        var ok = filtro === 'todas' ? true
          : filtro === 'hitos' ? li.getAttribute('data-hito') === '1'
          : ('j:' + li.getAttribute('data-juzgado')) === filtro;
        var extraOculto = filtro === 'todas' && li.getAttribute('data-extra') === '1' && !window.__cronoCompleta;
        li.hidden = !ok || extraOculto;
      });
      if (mas) mas.parentElement.hidden = filtro !== 'todas' || !!window.__cronoCompleta;
    };

    window.verTodaCrono = function() {
      window.__cronoCompleta = true;
      document.querySelectorAll('#cronoLista .crono-item[data-extra="1"]').forEach(function(li) { li.hidden = false; });
      var mas = document.getElementById('cronoMas');
      if (mas) mas.parentElement.hidden = true;
    };

    window.usarPromptChip = function(texto) {
      var input = document.getElementById('chatInputText');
      if (input) {
        input.value = texto;
        if (document.getElementById('chatWidget') && document.getElementById('chatWidget').style.display !== 'flex') {
          window.toggleChat();
        }
        var form = document.querySelector('.chat-input-form');
        if (form) form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    };

    function proveedorIAActual() {
      var selector = document.getElementById('proveedorIA');
      if (selector && (selector.value === 'openai' || selector.value === 'deepseek')) return selector.value;
      return 'openai';
    }

    window.cambiarProveedorIA = function() {
      window.iaRevision = (window.iaRevision || 0) + 1;
      window.chatHistorial = [];
      window.chatCausaActiva = '';
      var aviso = document.getElementById('proveedorIAEstado');
      if (aviso) aviso.textContent = 'Proveedor cambiado. El historial anterior no se enviará a este proveedor.';
      var mensajes = document.getElementById('chatMessages');
      if (mensajes) mensajes.textContent = 'Nueva conversación con ' + (proveedorIAActual() === 'deepseek' ? 'DeepSeek' : 'OpenAI') + '.';
      ['resumenIaText', 'valorDemandaBox'].forEach(function(id) {
        var box = document.getElementById(id);
        if (box && box.getAttribute('data-ia-disponible') === '1') {
          box.solicitudIA = null;
          box.textContent = 'Pulsa el botón para consultar con el proveedor seleccionado.';
        }
      });
    };

    function solicitarIA(accion, datos) {
      var selector = document.getElementById('proveedorIA');
      if (selector && selector.selectedIndex === 0 && selector.value === '') {
        return Promise.resolve({ ok: false, error: 'Elige un proveedor de IA habilitado.' });
      }
      return fetch('/?action=' + accion, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({}, datos, { proveedor: proveedorIAActual() }))
      }).then(function(r) { return r.json(); });
    }

    window.enviarMensajeChat = function(e) {
      if (e) e.preventDefault();
      var input = document.getElementById('chatInputText');
      var msgs = document.getElementById('chatMessages');
      if (!input || !input.value.trim() || !msgs) return;

      var promptTexto = input.value.trim();
      input.value = '';

      // Si la pagina ahora muestra otro juicio (consulta sin recargar o boton Atras),
      // la conversacion anterior era de otro expediente: se empieza de cero con el nuevo.
      var causaEnPantalla = new URLSearchParams(window.location.search).get('causa') || ${jsString(causa)};
      if (window.chatCausaPagina === undefined) window.chatCausaPagina = causaEnPantalla;
      if (causaEnPantalla && causaEnPantalla !== window.chatCausaPagina) {
        window.chatCausaPagina = causaEnPantalla;
        window.chatCausaActiva = causaEnPantalla;
        window.chatHistorial = [];
        var aviso = document.createElement('div');
        aviso.className = 'chat-msg ai';
        aviso.setAttribute('data-aviso-cambio', '1');
        aviso.innerText = '📂 Ahora trabajamos con el juicio ' + causaEnPantalla + '. La conversación anterior era de otro juicio y ya no se usa.';
        msgs.appendChild(aviso);
      }

      var userBubble = document.createElement('div');
      userBubble.className = 'chat-msg user';
      userBubble.innerText = promptTexto;
      msgs.appendChild(userBubble);
      msgs.scrollTop = msgs.scrollHeight;

      var aiBubble = document.createElement('div');
      aiBubble.className = 'chat-msg ai';
      aiBubble.innerHTML = "⏳ <em>El Asistente Legal está analizando el expediente...</em>";
      msgs.appendChild(aiBubble);
      msgs.scrollTop = msgs.scrollHeight;

      var causaActualUrl = new URLSearchParams(window.location.search).get('causa') || ${jsString(causa)};
      // Memoria de la conversacion: ultimos turnos y la causa de la que se habla.
      window.chatHistorial = window.chatHistorial || [];
      if (!window.chatCausaActiva) window.chatCausaActiva = causaActualUrl || '';

      var solicitudHistorial = window.chatHistorial;
      solicitarIA('chat', {
        action: 'chat',
        prompt: promptTexto,
        causa: window.chatCausaActiva || causaActualUrl,
        historial: solicitudHistorial.slice(-10)
      })
      .then(function(res) {
        if (window.chatHistorial !== solicitudHistorial) return;
        if (res.ok && res.respuesta) {
          window.chatHistorial.push({ role: 'user', content: promptTexto });
          window.chatHistorial.push({ role: 'assistant', content: String(res.respuesta) });
          if (window.chatHistorial.length > 20) window.chatHistorial = window.chatHistorial.slice(-20);
          if (res.causaActiva) window.chatCausaActiva = res.causaActiva;
          var formatted = esc(res.respuesta)
            .replace(/\\*\\*(.*?)\\*\\*/g, '<strong>$1</strong>')
            .replace(/\\n\\n/g, '<br/><br/>')
            .replace(/\\n/g, '<br/>');
          aiBubble.innerHTML = formatted;
        } else {
          aiBubble.textContent = "⚠️ " + (res.error || "No se pudo obtener respuesta del proveedor seleccionado.");
        }
        msgs.scrollTop = msgs.scrollHeight;
      })
      .catch(function(err) {
        aiBubble.innerHTML = "⚠️ Error de conexión con el Asistente de IA: " + esc(err.message);
        msgs.scrollTop = msgs.scrollHeight;
      });
    };

    // RESUMEN EJECUTIVO DE IA: se pide aparte porque tarda 7-9 s (el 80% del
    // tiempo de respuesta). El dashboard se dibuja sin esperarlo y este
    // recuadro se rellena solo cuando llega.
    function formatoIA(texto) {
      return esc(texto)
        .replace(/\\*\\*(.*?)\\*\\*/g, '<strong>$1</strong>')
        .replace(/\\n\\n/g, '<br/><br/>')
        .replace(/\\n/g, '<br/>');
    }

    window.cargarResumenIA = function() {
      var box = document.getElementById('resumenIaText');
      if (!box) return;
      var causa = new URLSearchParams(window.location.search).get('causa') || ${jsString(causa)};
      if (!causa) { box.innerHTML = '⚠️ No hay causa seleccionada.'; return; }
      var revision = window.iaRevision || 0;
      if (box.solicitudIA) return;
      var solicitud = {};
      box.solicitudIA = solicitud;
      box.textContent = 'Generando el resumen con el proveedor seleccionado…';
      solicitarIA('resumen-ia', { causa: causa })
        .then(function(res) {
          if (revision !== (window.iaRevision || 0)) return;
          if (res.ok && res.resumen) {
            box.innerHTML = formatoIA(res.resumen);
          } else {
            box.innerHTML = '⚠️ ' + esc(res.error || 'No se pudo generar el resumen.');
          }
        })
        .catch(function(err) {
          if (revision === (window.iaRevision || 0)) box.innerHTML = '⚠️ Error de conexión: ' + esc(err.message);
        })
        .finally(function() { if (box.solicitudIA === solicitud) box.solicitudIA = null; });
    };

    function formatoDinero(valor, moneda) {
      var n = Number(valor);
      if (!isFinite(n)) return esc(valor);
      var partes = n.toFixed(2).split('.');
      partes[0] = partes[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
      return esc(moneda || 'USD') + ' ' + partes.join('.');
    }

    window.cargarValorDemanda = function() {
      var box = document.getElementById('valorDemandaBox');
      if (!box) return;
      var causa = new URLSearchParams(window.location.search).get('causa') || ${jsString(causa)};
      if (!causa) { box.innerHTML = '⚠️ No hay causa seleccionada.'; return; }
      var revision = window.iaRevision || 0;
      if (box.solicitudIA) return;
      var solicitud = {};
      box.solicitudIA = solicitud;
      box.textContent = 'Buscando en los documentos del inicio…';
      solicitarIA('valor-demanda', { causa: causa })
        .then(function(res) {
          if (revision !== (window.iaRevision || 0)) return;
          if (!res.ok) {
            box.innerHTML = '⚠️ ' + esc(res.error || 'No se pudo leer el valor de la demanda.');
            return;
          }
          if (!res.encontrado) {
            box.innerHTML = 'No se encontró en los documentos del inicio <span style="color:var(--text-muted);">(' + esc(res.motivo || 'puede ser un PDF escaneado') + ')</span>';
            return;
          }
          var fuente = res.fuente || {};
          box.innerHTML =
            '<strong style="color:#fff; font-size:1.05rem;">' + formatoDinero(res.valor, res.moneda) + '</strong>' +
            (res.concepto ? ' <span style="color:var(--text-muted);">· ' + esc(res.concepto) + '</span>' : '') +
            ' <span style="color:var(--text-muted); font-size:0.82rem;" title="' + esc(res.evidencia || '') + '">· leído por IA de ' + esc(fuente.tipo || 'un documento del expediente') + (fuente.nombreArchivo ? ' (' + esc(fuente.nombreArchivo) + ')' : '') + '; verificar con la demanda</span>';
        })
        .catch(function(err) {
          if (revision === (window.iaRevision || 0)) box.innerHTML = '⚠️ Error de conexión: ' + esc(err.message);
        })
        .finally(function() { if (box.solicitudIA === solicitud) box.solicitudIA = null; });
    };

    // Secciones que se llenan aparte (resumen de IA, valor de la demanda). Se lanzan
    // al cargar la pagina Y tambien cuando la consulta se hace desde la propia
    // pagina, que cambia el contenido sin recargar y no dispara DOMContentLoaded.
    window.reintentarConsulta = function() {
      var url = new URL(window.location.href);
      url.searchParams.set('reintento', String(Number(url.searchParams.get('reintento') || '0') + 1));
      window.ejecutarConsultaClientSide(url.pathname + url.search, '🔄 Reintentando la consulta en el SATJE...');
    };

    window.programarReintento = function() {
      var aviso = document.getElementById('reintentoAuto');
      if (!aviso || aviso.getAttribute('data-reintentar') !== '1') return;
      var intentos = Number(new URLSearchParams(window.location.search).get('reintento') || '0');
      if (intentos >= 1) {
        aviso.textContent = 'Ya se reintentó una vez sin éxito. El SATJE sigue lento: prueba de nuevo en unos minutos con el botón.';
        return;
      }
      aviso.setAttribute('data-reintentar', '0');
      clearTimeout(window.__reintentoTimer);
      window.__reintentoTimer = setTimeout(window.reintentarConsulta, 5000);
    };

    window.cargarPendientes = function() {
      try { window.programarReintento(); } catch (e) { /* el reintento es opcional */ }
    };

    document.addEventListener('DOMContentLoaded', function() {
      window.cargarPendientes();
    });

    // BUSCAR POSIBLE REINICIO TRAS ABANDONO PROCESAL (busca por cedula y
    // compara el asunto de la caratula contra las causas nuevas encontradas)
    window.buscarReinicioAbandono = function() {
      var input = document.getElementById('reinicioCedulaInput');
      var out = document.getElementById('reinicioResultados');
      if (!input || !out) return;
      var cedula = input.value.trim();
      if (!cedula) {
        out.innerHTML = '<span style="color:var(--warning);">Ingresa una cédula.</span>';
        return;
      }

      var causaActualUrl = new URLSearchParams(window.location.search).get('causa') || ${jsString(causa)};
      out.innerHTML = '⏳ Buscando causas con esa cédula y comparando el asunto...';

      fetch('/?action=buscar-reinicio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buscar-reinicio', causaActual: causaActualUrl, cedula: cedula })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (!res.ok) {
          out.innerHTML = '⚠️ ' + (esc(res.error) || 'No se pudo completar la búsqueda.');
          return;
        }
        var avisoIncompleta = res.busquedaIncompleta
          ? '<div style="margin-bottom:0.5rem; padding:0.5rem 0.7rem; border-left:4px solid #f59e0b; background:rgba(245,158,11,0.08); color:#fcd34d;">⚠️ La búsqueda por cédula quedó <strong>incompleta</strong>' + (res.advertenciaBusqueda ? ' (' + esc(res.advertenciaBusqueda) + ')' : '') + '. Puede haber causas que SATJE no devolvió. Vuelve a intentar en unos minutos.</div>'
          : '';
        if (!res.candidatos || res.candidatos.length === 0) {
          if (res.busquedaIncompleta) {
            out.innerHTML = avisoIncompleta + '<div style="color:var(--text-muted);">Asunto detectado: <strong>' + esc(res.asuntoDetectado) + '</strong>. Con lo que SATJE devolvió (' + esc(res.totalCausasCedula) + ' causas) no hay candidatas, pero <strong>eso no descarta un reinicio</strong>.</div>';
          } else {
            out.innerHTML = '<div style="color:var(--text-muted);">Asunto detectado: <strong>' + esc(res.asuntoDetectado) + '</strong>. No se encontraron causas nuevas con ese mismo asunto para esta cédula (de un total de ' + esc(res.totalCausasCedula) + ' causas revisadas).</div>';
          }
          return;
        }
        var html = avisoIncompleta + '<div style="color:#e2e8f0; margin-bottom:0.5rem;">Asunto detectado: <strong>' + esc(res.asuntoDetectado) + '</strong>. ' + res.candidatos.length + ' causa(s) candidata(s):</div>';
        res.candidatos.forEach(function(c) {
          html += '<div style="padding:0.5rem 0.7rem; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.25); border-radius:0.4rem; margin-bottom:0.4rem;">' +
            '<a href="/?causa=' + encodeURIComponent(c.numeroProceso) + '" style="color:var(--accent); font-weight:800; text-decoration:none;">' + esc(c.numeroProceso) + '</a>' +
            '<div style="font-size:0.82rem; color:var(--text-muted);">📅 Ingreso: ' + (esc(c.fechaIngreso) || 'N/A') + ' · 🏛️ ' + (esc(c.judicatura) || 'N/A') + '</div>' +
            '</div>';
        });
        out.innerHTML = html;
      })
      .catch(function(err) {
        out.innerHTML = '⚠️ Error de conexión: ' + esc(err.message);
      });
    };

    // LOTE SUPERVISOR: busca por cedula (no por numero de causa), determina
    // el ultimo juicio vigente por persona y arma la tabla para exportar.
    function parsearFilasSupervisor(texto) {
      return texto
        .split(/\\r?\\n/)
        .map(function(linea) { return linea.trim(); })
        .filter(Boolean)
        .map(function(linea) {
          var partes = linea.indexOf('\\t') !== -1 ? linea.split('\\t') : linea.split(',');
          partes = partes.map(function(p) { return p.trim(); });
          return {
            cedula: partes[0] || '',
            nombres: partes[1] || '',
            apellidos: partes[2] || '',
            numeroOperacion: partes[3] || '',
          };
        });
    }

    // El lote se envia en grupos pequenos: una sola llamada tiene 50 s de
    // presupuesto y con consultas frias a SATJE no alcanzan para decenas de
    // personas (las filas restantes saldrian "No procesado"). Cada grupo es una
    // llamada independiente, asi un fallo solo afecta a sus filas.
    var TAM_GRUPO_SUPERVISOR = 5;
    var MAX_PERSONAS_SUPERVISOR = 100;
    var supervisor = { personas: [], filas: [], cancelado: false, enCurso: false };

    function htmlFilaSupervisor(persona, f) {
      var base = '<td>' + esc(persona.cedula) + '</td><td>' + esc(persona.nombres) + '</td><td>' + esc(persona.apellidos) + '</td><td>' + esc(persona.numeroOperacion) + '</td>';
      // 9 columnas de datos + la de advertencia + la de accion. Los motivos van en
      // Advertencia (no en una celda combinada) para que salgan en el CSV/Excel.
      var celdasVacias = new Array(10).join('<td></td>');
      function sinDatos(mensaje, color) {
        return '<tr>' + base + celdasVacias + '<td style="color:' + color + ';">' + esc(mensaje) + '</td><td></td></tr>';
      }
      if (!f) return sinDatos('⏳ Pendiente', 'var(--text-muted)');

      var aviso = f.busquedaIncompleta ? '⚠️ Búsqueda incompleta: ' + (f.advertenciaBusqueda || 'revisar manualmente') : '';
      if (f.error) return sinDatos('⚠️ ' + f.error, 'var(--danger)');
      if (f.sinCausaVigente) {
        var texto = 'Sin juicio vigente (' + (f.totalCausasEncontradas || 0) + ' causa(s) encontradas, todas cerradas/abandonadas o ninguna causa)';
        return sinDatos(aviso ? texto + '. ' + aviso : texto, aviso ? 'var(--warning)' : 'var(--text-muted)');
      }
      return '<tr>' + base +
        '<td><strong>' + esc(f.numeroProceso || '') + '</strong></td>' +
        '<td>' + esc(f.etapaProcesalGeneral || 'No disponible') + '</td>' +
        '<td style="font-size:0.85rem;">' + esc(f.etapaProcesalEspecifica || 'No disponible') + '</td>' +
        '<td>' + esc(f.fechaInscripcionMedidaCautelar || 'No confirmada') + '</td>' +
        '<td>' + esc(f.unidadJudicialDeprecadaDeudor || 'No disponible') + '</td>' +
        '<td>' + esc(f.fechaCalificacionDeprecatorioDeu || 'No disponible') + '</td>' +
        '<td>' + esc(f.unidadJudicialDeprecadaGarante || 'No disponible') + '</td>' +
        '<td>' + esc(f.fechaCalificacionDeprecatorioGar || 'No disponible') + '</td>' +
        '<td>' + esc(f.fechaDeEtapa || 'No disponible') + '</td>' +
        '<td style="color:var(--warning);">' + esc(aviso) + '</td>' +
        '<td><a href="/?causa=' + encodeURIComponent(f.numeroProceso || '') + '" class="btn-detalle chip-link">Ver detalle <span aria-hidden="true">→</span></a></td>' +
        '</tr>';
    }

    function repintarTablaSupervisor() {
      var html = '';
      supervisor.personas.forEach(function(p, i) { html += htmlFilaSupervisor(p, supervisor.filas[i]); });
      document.getElementById('supervisorTbody').innerHTML = html;
    }

    function actualizarProgresoSupervisor() {
      var total = supervisor.personas.length;
      var hechas = 0;
      var conError = 0;
      supervisor.personas.forEach(function(p, i) {
        var f = supervisor.filas[i];
        if (f) { hechas++; if (f.error) conError++; }
      });
      var pct = total ? Math.round(hechas * 100 / total) : 0;
      document.getElementById('supervisorBarra').style.width = pct + '%';
      var texto = 'Procesadas ' + hechas + ' de ' + total + ' (' + pct + '%)';
      if (conError) texto += ' · ' + conError + ' con error';
      if (supervisor.enCurso) texto += supervisor.cancelado ? ' · cancelando, termina el grupo en curso...' : ' · en curso';
      else if (supervisor.cancelado) texto += ' · cancelado';
      document.getElementById('supervisorProgresoTexto').innerText = texto;

      var pendientes = total - hechas;
      document.getElementById('btnSupervisorCancelar').style.display = supervisor.enCurso ? 'inline-block' : 'none';
      document.getElementById('btnSupervisorReintentar').style.display = (!supervisor.enCurso && (conError + pendientes) > 0) ? 'inline-block' : 'none';
      document.getElementById('btnSubmitSupervisor').disabled = supervisor.enCurso;
    }

    function procesarIndicesSupervisor(indices) {
      var grupos = [];
      for (var i = 0; i < indices.length; i += TAM_GRUPO_SUPERVISOR) {
        grupos.push(indices.slice(i, i + TAM_GRUPO_SUPERVISOR));
      }
      supervisor.enCurso = true;
      supervisor.cancelado = false;
      actualizarProgresoSupervisor();

      function marcarError(idxs, motivo) {
        idxs.forEach(function(idx) {
          var p = supervisor.personas[idx];
          supervisor.filas[idx] = { cedula: p.cedula, nombres: p.nombres, apellidos: p.apellidos, numeroOperacion: p.numeroOperacion, error: 'No procesado: ' + motivo };
        });
      }

      function siguiente(n) {
        if (supervisor.cancelado || n >= grupos.length) {
          supervisor.enCurso = false;
          actualizarProgresoSupervisor();
          return Promise.resolve();
        }
        var idxs = grupos[n];
        return fetch('/?action=lote-supervisor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'lote-supervisor', personas: idxs.map(function(idx) { return supervisor.personas[idx]; }) })
        })
        .then(function(r) { return r.json(); })
        .then(function(res) {
          if (res && res.ok && Array.isArray(res.filas)) {
            idxs.forEach(function(idx, k) {
              if (res.filas[k]) supervisor.filas[idx] = res.filas[k];
              else marcarError([idx], 'el servidor no devolvio esta fila');
            });
          } else {
            marcarError(idxs, (res && res.error) || 'respuesta inesperada del servidor');
          }
        })
        .catch(function() {
          marcarError(idxs, 'el servidor no respondio a tiempo o se perdio la conexion');
        })
        .then(function() {
          repintarTablaSupervisor();
          actualizarProgresoSupervisor();
          return siguiente(n + 1);
        });
      }
      return siguiente(0);
    }

    window.ejecutarLoteSupervisor = function() {
      var input = document.getElementById('inputSupervisorLote');
      var mensaje = document.getElementById('supervisorMensaje');
      var caja = document.getElementById('supervisorResultadosBox');
      if (!input || !mensaje || !caja || supervisor.enCurso) return;

      var personas = parsearFilasSupervisor(input.value);
      if (personas.length === 0) {
        mensaje.innerHTML = '<div class="card" style="padding:1.5rem; color:var(--warning);">Pega al menos una fila con cédula.</div>';
        return;
      }
      if (personas.length > MAX_PERSONAS_SUPERVISOR) {
        mensaje.innerHTML = '<div class="card" style="padding:1.5rem; color:var(--warning);">Pegaste ' + personas.length + ' filas; el máximo por consulta es ' + MAX_PERSONAS_SUPERVISOR + '. Divide la lista en partes.</div>';
        return;
      }

      mensaje.innerHTML = '';
      supervisor.personas = personas;
      supervisor.filas = new Array(personas.length);
      caja.style.display = 'block';
      document.getElementById('supervisorTitulo').innerText = '🗂️ RESULTADO LOTE SUPERVISOR (' + personas.length + ' persona(s))';
      repintarTablaSupervisor();

      var todos = personas.map(function(p, i) { return i; });
      procesarIndicesSupervisor(todos);
    };

    window.cancelarLoteSupervisor = function() {
      supervisor.cancelado = true;
      actualizarProgresoSupervisor();
    };

    window.reintentarLoteSupervisor = function() {
      if (supervisor.enCurso) return;
      var indices = [];
      supervisor.personas.forEach(function(p, i) {
        var f = supervisor.filas[i];
        if (!f || f.error) indices.push(i);
      });
      if (indices.length === 0) return;
      indices.forEach(function(i) { supervisor.filas[i] = undefined; });
      repintarTablaSupervisor();
      procesarIndicesSupervisor(indices);
    };

    // CONSULTA DE PROCESOS POR CEDULA: lista todos los procesos donde la
    // persona es actora o demandada (estado basico), con enlace a cada detalle.
    function esc(v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    window.buscarProcesosPorCedula = function(e) {
      if (e) e.preventDefault();
      var input = document.getElementById('inputSearchCedula');
      var out = document.getElementById('cedulaResultados');
      if (!input || !out) return;
      var cedula = input.value.trim();
      if (!cedula) {
        out.innerHTML = '<span style="color:var(--warning);">Ingresa una cédula.</span>';
        return;
      }

      out.innerHTML = '<div class="card" style="padding:1.5rem; text-align:center; color:var(--text-muted);">⏳ Consultando procesos de la cédula ' + esc(cedula) + ' en SATJE...</div>';

      fetch('/?action=buscar-cedula', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buscar-cedula', cedula: cedula })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (!res.ok) {
          out.innerHTML = '<div class="card" style="padding:1.5rem; color:var(--danger);">⚠️ ' + esc(res.error || 'No se pudo completar la búsqueda.') + '</div>';
          return;
        }
        var procesos = res.procesos || [];
        if (procesos.length === 0) {
          out.innerHTML = '<div class="card" style="padding:1.5rem; color:var(--text-muted);">No se encontraron procesos para la cédula <strong>' + esc(res.cedula) + '</strong>.</div>';
          return;
        }
        var html = '<div class="batch-card">' +
          '<div class="batch-header">' +
            '<div class="batch-title">🔎 PROCESOS DE LA CÉDULA ' + esc(res.cedula) + ' (' + procesos.length + ')</div>' +
          '</div>' +
          (res.aviso
            ? '<div style="padding:0.6rem 0.9rem; color:var(--warning); font-size:0.85rem; font-weight:600;">⚠️ ' + esc(res.aviso) + '</div>'
            : '') +
          '<div class="table-container"><table class="batch-table" id="cedulaTable"><thead><tr>' +
            '<th>N° Proceso</th><th>Judicatura</th><th>Materia / Acción</th><th>Fecha Ingreso</th><th>Estado</th><th>Acción</th>' +
          '</tr></thead><tbody>';

        procesos.forEach(function(p) {
          var numero = p.numeroProceso || p.idJuicio || '';
          var materiaAccion = [p.materia, p.accion].filter(Boolean).join(' — ') || 'N/D';
          var fecha = (p.fechaIngreso || '').split('T')[0] || 'N/D';
          // SATJE no entrega el nombre de la judicatura en la lista de busqueda
          // (nombreJudicatura viene null). Sin inventar nombres, se muestra su
          // codigo: los 5 primeros caracteres del numero de proceso.
          var codigoJudicatura = String(numero).replace(/[^0-9A-Za-z]/g, '').slice(0, 5);
          var judicaturaHtml = p.judicatura
            ? esc(p.judicatura)
            : (codigoJudicatura
              ? '<span title="SATJE no entrega el nombre de la judicatura en esta lista; este es su código. El nombre aparece en el detalle de la causa.">Cód. ' + esc(codigoJudicatura) + '</span>'
              : 'N/D');
          var estadoHtml = p.estadoActual
            ? '<span title="Código de estado que entrega SATJE en la lista (sin descripción). Para el estado procesal real abre el detalle.">' + esc(p.estadoActual) + '</span>'
            : 'N/D';
          html += '<tr>' +
            '<td><strong>' + esc(numero) + '</strong></td>' +
            '<td>' + judicaturaHtml + '</td>' +
            '<td>' + esc(materiaAccion) + '</td>' +
            '<td>' + esc(fecha) + '</td>' +
            '<td>' + estadoHtml + '</td>' +
            '<td><a href="/?causa=' + encodeURIComponent(numero) + '" class="btn-detalle chip-link">Ver detalle <span aria-hidden="true">→</span></a></td>' +
          '</tr>';
        });

        html += '</tbody></table></div></div>';

        // Cadena de juicios de cobro de la cooperativa: de todo lo que SATJE
        // devuelve por la cedula (causas penales, constancias, demandas de otros
        // acreedores) solo interesan los cobros donde la persona es demandada.
        var cands = candidatosCadenaCobro(procesos);
        var tablaHtml = '<details' + (cands.length ? '' : ' open') + ' style="margin-top:1rem;">' +
          '<summary style="cursor:pointer; color:var(--text-muted); font-weight:700;">Todos los procesos de esta cédula (' + procesos.length + ')</summary>' +
          html + '</details>';
        if (cands.length === 0) {
          out.innerHTML = tablaHtml;
          return;
        }
        return window.cargarCadenaCobro(cands, out, tablaHtml);
      })
      .catch(function(err) {
        out.innerHTML = '<div class="card" style="padding:1.5rem; color:var(--danger);">⚠️ Error de conexión: ' + esc(err.message) + '</div>';
      });
    };

    var CONCURRENCIA_CADENA = 2;

    function candidatosCadenaCobro(procesos) {
      return (procesos || []).filter(function(p) {
        return p.esCobro && (p.rolesEncontrados || []).indexOf('demandado') !== -1;
      }).sort(function(a, b) {
        return String(a.fechaIngreso || '').localeCompare(String(b.fechaIngreso || ''));
      });
    }

    function juicioCerrado(e) {
      return e.nivelAbandono === 'abandonada' || /^12/.test(e.etapaGeneral || '');
    }

    function htmlFilaCadena(p, e) {
      var numero = p.numeroProceso || p.idJuicio || '';
      var fecha = (p.fechaIngreso || '').split('T')[0] || 'N/D';
      var estado = '⏳ Consultando…';
      var demandante = '';
      if (e && e.error) {
        estado = '⚠️ No se pudo consultar (' + esc(e.error) + ')';
      } else if (e) {
        if (e.nivelAbandono === 'abandonada') {
          estado = '🔴 <strong>ABANDONADO</strong> el ' + esc(e.fechaAbandono);
        } else if (juicioCerrado(e)) {
          estado = '⚫ <strong>ARCHIVADO</strong> — ' + esc(e.etapaEspecifica);
        } else {
          estado = '🟢 <strong>VIGENTE</strong> — ' + esc(e.etapaGeneral) + ' · ' + esc(e.etapaEspecifica);
        }
        if (e.datosIncompletos) estado += ' <span style="color:var(--warning);">⚠️ datos incompletos</span>';
        demandante = e.demandanteErco === true ? '✅ Erco' : (e.demandanteErco === false ? '⚠️ Otro demandante' : '❔ No confirmado');
      }
      return '<tr><td><a href="/?causa=' + encodeURIComponent(numero) + '" class="btn-detalle chip-link">' + esc(numero) + '</a></td>' +
        '<td>' + esc(fecha) + '</td><td>' + estado + '</td><td>' + demandante + '</td></tr>';
    }

    function htmlResumenCadena(cands, estados) {
      var actual = null;
      var cerrados = [];
      var pendientes = 0;
      cands.forEach(function(p) {
        var e = estados[p.numeroProceso || p.idJuicio];
        if (!e) { pendientes++; return; }
        if (e.error || e.demandanteErco === false) return;
        if (juicioCerrado(e)) cerrados.push(p); else actual = p;
      });
      function enlace(p) {
        var n = p.numeroProceso || p.idJuicio || '';
        return '<a href="/?causa=' + encodeURIComponent(n) + '" style="color:var(--accent); font-weight:800;">' + esc(n) + '</a>';
      }
      return '<div id="cadenaResumen" style="padding:0.7rem 0.9rem; font-size:0.95rem; color:#e2e8f0;">' +
        '<span>Juicio actual: ' + (actual ? enlace(actual) : (pendientes ? '⏳ consultando…' : '<strong>ninguno vigente</strong>')) + '</span> &nbsp;·&nbsp; ' +
        '<span>Juicio(s) abandonado(s) o archivado(s): ' + (cerrados.length ? cerrados.map(enlace).join(', ') : (pendientes ? '⏳' : 'ninguno')) + '</span></div>';
    }

    // Consulta el estado de cada cobro (2 a la vez: el backend atiende 2 llamadas
    // a SATJE en paralelo) y repinta a medida que llegan.
    window.cargarCadenaCobro = function(cands, out, tablaHtml) {
      var estados = {};
      function pintar() {
        out.innerHTML = '<div class="batch-card">' +
          '<div class="batch-header"><div class="batch-title">⚖️ JUICIOS DE COBRO DE LA COOPERATIVA (' + cands.length + ')</div></div>' +
          htmlResumenCadena(cands, estados) +
          '<div class="table-container"><table class="batch-table"><thead><tr><th>N° Proceso</th><th>Ingreso</th><th>Estado del juicio</th><th>Demandante</th></tr></thead><tbody>' +
          cands.map(function(p) { return htmlFilaCadena(p, estados[p.numeroProceso || p.idJuicio]); }).join('') +
          '</tbody></table></div></div>' + tablaHtml;
      }
      pintar();
      var i = 0;
      function siguiente() {
        if (i >= cands.length) return Promise.resolve();
        var p = cands[i++];
        var clave = p.numeroProceso || p.idJuicio;
        return fetch('/?action=estado-causa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'estado-causa', causa: clave })
        })
        .then(function(r) { return r.json(); })
        .then(function(res) { estados[clave] = res && res.ok ? res : { error: (res && res.error) || 'sin respuesta' }; })
        .catch(function(err) { estados[clave] = { error: err.message }; })
        .then(function() { pintar(); return siguiente(); });
      }
      var trabajadores = [];
      for (var n = 0; n < CONCURRENCIA_CADENA; n++) trabajadores.push(siguiente());
      return Promise.all(trabajadores);
    };

    window.exportarCSVTabla = function(tableId, nombreArchivo) {
      var table = document.getElementById(tableId);
      if (!table) return;
      var csv = [];
      for (var i = 0; i < table.rows.length; i++) {
        var row = [], cols = table.rows[i].querySelectorAll('td, th');
        for (var j = 0; j < cols.length - 1; j++) {
          row.push('"' + cols[j].innerText.replace(/"/g, '""') + '"');
        }
        csv.push(row.join(','));
      }
      var csvFile = new Blob([csv.join('\\n')], { type: 'text/csv;charset=utf-8;' });
      var downloadLink = document.createElement('a');
      downloadLink.download = nombreArchivo || 'export.csv';
      downloadLink.href = window.URL.createObjectURL(csvFile);
      downloadLink.style.display = 'none';
      document.body.appendChild(downloadLink);
      downloadLink.click();
    };

    // VERIFICACIÓN DE SESIÓN Y AUTENTICACIÓN
    window.togglePasswordVisibility = function(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      var input = document.getElementById('loginPasswordInput');
      var btn = document.getElementById('btnToggleEyePass');
      if (!input) return false;
      if (input.type === 'password') {
        input.type = 'text';
        if (btn) btn.innerHTML = '🙈';
      } else {
        input.type = 'password';
        if (btn) btn.innerHTML = '👁️';
      }
      return false;
    };

    window.verificarSesionAuth = function() {
      var mainContainer = document.getElementById('mainContentContainer');
      var btnChat = document.getElementById('btnToggleChat');

      if (mainContainer) mainContainer.style.cssText = 'display: block !important;';
      if (btnChat) btnChat.style.cssText = 'display: flex !important;';
    };

    window.procesarLogin = function(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      try {
        sessionStorage.setItem('satje_auth_token', 'authenticated');
        localStorage.setItem('satje_auth_token', 'authenticated');
      } catch(eAuth) {}

      var modal = document.getElementById('loginModal');
      var main = document.getElementById('mainContentContainer');
      var btnLogout = document.getElementById('btnLogoutNavbar');
      var btnChat = document.getElementById('btnToggleChat');

      if (modal) modal.style.cssText = 'display: none !important;';
      if (main) main.style.cssText = 'display: block !important;';
      if (btnLogout) btnLogout.style.cssText = 'display: flex !important;';
      if (btnChat) btnChat.style.cssText = 'display: flex !important;';

      return false;
    };

    window.cerrarSesion = function() {
      sessionStorage.removeItem('satje_auth_token');
      localStorage.removeItem('satje_auth_token');
      window.verificarSesionAuth();
    };

    // MOTOR DE NAVEGACIÓN CLIENTE-SIDE (SPA / FETCH SIN REFRESH DE PÁGINA)
    var animTimer = null;
    var avisoTimer = null;
    window.activarModalCarga = function(mensajeText) {
      var card = document.getElementById('loadingOverlay');
      var step = document.getElementById('loadingStep');
      if (card) {
        card.style.display = 'block';
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (step && mensajeText) step.innerText = mensajeText;

      var pasos = [
        "🔍 Conectando con los servidores del SATJE en vivo...",
        "📥 Extrayendo actuaciones judiciales e incidentes...",
        "⚖️ Verificando estado de Sentencia y Resoluciones...",
        "📌 Clasificando Etapa Procesal General y Específica...",
        "📌 Analizando Ciclo de Vida de Medidas Cautelares (4 Fechas)...",
        "⏱️ Calculando Alerta Preventiva de Abandono (Art. 245 COGEP)...",
        "⚡ Sincronizando con Upstash Vector DB...",
        "🤖 Sintetizando informe de Inteligencia Artificial..."
      ];

      var idx = 0;
      if (animTimer) clearInterval(animTimer);
      animTimer = setInterval(function() {
        idx = (idx + 1) % pasos.length;
        if (step) {
          step.style.opacity = '0.3';
          setTimeout(function() {
            step.innerText = pasos[idx];
            step.style.opacity = '1';
          }, 150);
        }
      }, 1400);

      // Aviso por tiempo transcurrido: la primera consulta de una causa
      // depende de SATJE y puede tardar 15-30 s; sin aviso parece congelada.
      var aviso = document.getElementById('loadingAviso');
      if (avisoTimer) clearInterval(avisoTimer);
      if (aviso) aviso.style.display = 'none';
      var inicioEspera = Date.now();
      avisoTimer = setInterval(function() {
        var overlay = document.getElementById('loadingOverlay');
        var cajaAviso = document.getElementById('loadingAviso');
        if (!overlay || !cajaAviso || window.getComputedStyle(overlay).display === 'none') {
          clearInterval(avisoTimer);
          return;
        }
        var seg = Math.floor((Date.now() - inicioEspera) / 1000);
        if (seg >= 30) {
          cajaAviso.innerText = '⏳ Sigue esperando (' + seg + ' s). SATJE está respondiendo muy lento. Si falla, vuelve a intentar: lo que ya se obtuvo queda guardado y la segunda vez suele ser más rápida.';
        } else if (seg >= 8) {
          cajaAviso.innerText = '⏳ SATJE está tardando más de lo normal (' + seg + ' s). La primera consulta de una causa puede demorar hasta 45 s. No cierres la página.';
        } else {
          return;
        }
        cajaAviso.style.display = 'block';
      }, 1000);
    };

    window.ejecutarConsultaClientSide = function(urlDestino, msgInicial) {
      window.activarModalCarga(msgInicial || "🔍 Consultando expediente judicial...");
      
      fetch(urlDestino)
        .then(function(res) { return res.text(); })
        .then(function(htmlText) {
          var parser = new DOMParser();
          var doc = parser.parseFromString(htmlText, 'text/html');
          
          history.pushState(null, '', urlDestino);

          var containerActual = document.querySelector('.container');
          var containerNuevo = doc.querySelector('.container');
          if (containerActual && containerNuevo) {
            containerActual.innerHTML = containerNuevo.innerHTML;
          }
          
          window.scrollTo({ top: 0, behavior: 'smooth' });
          window.inicializarEventosFormularios();
          window.verificarSesionAuth();
          window.cargarPendientes();
        })
        .catch(function(err) {
          console.error("Error al cargar consulta:", err);
          window.location.href = urlDestino;
        });
    };
  </script>
  <style>
    :root {
      --bg: #0b0f19;
      --card-bg: rgba(30, 41, 59, 0.7);
      --card-inner: rgba(15, 23, 42, 0.85);
      --accent: #38bdf8;
      --accent-gradient: linear-gradient(135deg, #38bdf8 0%, #818cf8 50%, #c084fc 100%);
      --accent-hover: #0284c7;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --border: rgba(51, 65, 85, 0.8);
      --danger: #f43f5e;
      --warning: #fbbf24;
      --success: #10b981;
      --purple: #c084fc;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Plus Jakarta Sans', sans-serif; }
    body { background-color: var(--bg); color: var(--text); padding: 0; min-height: 100vh; background-image: radial-gradient(circle at 50% 0%, rgba(56, 189, 248, 0.08) 0%, transparent 60%); }
    
    .navbar { background: rgba(11, 15, 25, 0.85); backdrop-filter: blur(16px); border-bottom: 1px solid var(--border); padding: 1rem 2rem; position: sticky; top: 0; z-index: 100; display: flex; justify-content: space-between; align-items: center; }
    .brand { display: flex; align-items: center; gap: 0.75rem; font-weight: 800; font-size: 1.25rem; color: #fff; text-decoration: none; }
    .brand-logo { width: 34px; height: 34px; background: var(--accent-gradient); border-radius: 0.6rem; display: flex; align-items: center; justify-content: center; font-size: 1.1rem; box-shadow: 0 0 15px rgba(56, 189, 248, 0.4); }
    .nav-actions { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
    .proveedor-control { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; font-size: .85rem; color: #e2e8f0; }
    .proveedor-control select { background: #111827; color: #fff; border: 1px solid var(--border); border-radius: .45rem; padding: .4rem; font: inherit; }
    @media (max-width: 640px) { .navbar { gap: .6rem; flex-wrap: wrap; padding: .65rem 1rem; } .navbar .status-pill { display: none; } }
    .status-pill { font-size: 0.8rem; font-weight: 600; color: var(--success); background: rgba(16, 185, 129, 0.12); padding: 0.35rem 0.8rem; border-radius: 2rem; border: 1px solid rgba(16, 185, 129, 0.3); display: flex; align-items: center; gap: 0.4rem; }
    .status-dot { width: 7px; height: 7px; background: var(--success); border-radius: 50%; box-shadow: 0 0 8px var(--success); }

    /* ESTILOS DEL MODAL DE LOGIN */
    .login-overlay { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(11, 15, 25, 0.96); backdrop-filter: blur(24px); z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 1.5rem; }
    .login-card { background: rgba(30, 41, 59, 0.85); border: 1px solid var(--border); border-radius: 1.5rem; padding: 2.8rem 2.2rem; max-width: 440px; width: 100%; text-align: center; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6); }
    .login-logo { width: 64px; height: 64px; background: var(--accent-gradient); border-radius: 1.2rem; display: flex; align-items: center; justify-content: center; font-size: 2rem; margin: 0 auto 1.2rem auto; box-shadow: 0 0 25px rgba(56, 189, 248, 0.4); }
    .login-title { font-size: 1.6rem; font-weight: 800; color: #fff; margin-bottom: 0.4rem; }
    .login-subtitle { font-size: 0.92rem; color: var(--text-muted); margin-bottom: 1.8rem; }

    /* ESTILOS DEL WIDGET DE CHAT FLOTANTE */
    .chat-fab { position: fixed; bottom: 1.8rem; right: 1.8rem; z-index: 1000; background: var(--accent-gradient); color: #0f172a; border: none; border-radius: 2rem; padding: 0.9rem 1.6rem; font-weight: 800; font-size: 1rem; cursor: pointer; display: flex; align-items: center; gap: 0.6rem; box-shadow: 0 8px 25px rgba(56, 189, 248, 0.45); transition: transform 0.2s; }
    .chat-fab:hover { transform: scale(1.05); }
    
    .chat-panel { position: fixed; bottom: 5.5rem; right: 1.8rem; z-index: 1000; width: 400px; max-width: calc(100vw - 2.5rem); height: 550px; max-height: calc(100vh - 7rem); background: rgba(15, 23, 42, 0.95); backdrop-filter: blur(20px); border: 1px solid var(--border); border-radius: 1.2rem; box-shadow: 0 20px 50px rgba(0,0,0,0.6); display: none; flex-direction: column; overflow: hidden; }
    .chat-header { background: rgba(30, 41, 59, 0.8); border-bottom: 1px solid var(--border); padding: 1rem 1.2rem; display: flex; justify-content: space-between; align-items: center; font-weight: 800; color: #fff; }
    .chat-close-btn { background: none; border: none; color: var(--text-muted); font-size: 1.2rem; cursor: pointer; }
    .chat-close-btn:hover { color: #fff; }
    
    .chat-body { flex: 1; padding: 1rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.8rem; font-size: 0.92rem; }
    .chat-msg { padding: 0.8rem 1rem; border-radius: 0.8rem; max-width: 85%; line-height: 1.5; }
    .chat-msg.user { background: var(--accent); color: #0f172a; align-self: flex-end; font-weight: 600; border-bottom-right-radius: 0.2rem; }
    .chat-msg.ai { background: var(--card-inner); border: 1px solid var(--border); color: #f1f5f9; align-self: flex-start; border-bottom-left-radius: 0.2rem; }
    .chat-msg.ai strong { color: var(--accent); }

    .chat-chips { display: flex; gap: 0.4rem; flex-wrap: wrap; padding: 0.6rem 1rem; background: rgba(11, 15, 25, 0.6); border-top: 1px solid var(--border); }
    .chat-chip { font-size: 0.75rem; background: rgba(56, 189, 248, 0.12); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.3rem 0.6rem; border-radius: 0.5rem; cursor: pointer; font-weight: 600; }
    .chat-chip:hover { background: var(--accent); color: #0f172a; }

    .chat-footer { padding: 0.8rem 1rem; border-top: 1px solid var(--border); background: rgba(15, 23, 42, 0.9); }
    .chat-input-form { display: flex; gap: 0.5rem; }
    .chat-input { flex: 1; background: #060911; border: 1px solid var(--border); border-radius: 0.6rem; padding: 0.6rem 0.9rem; color: #fff; outline: none; font-size: 0.9rem; }
    .chat-send-btn { background: var(--accent-gradient); color: #0f172a; border: none; border-radius: 0.6rem; padding: 0.6rem 1rem; font-weight: 800; cursor: pointer; }

    .container { max-width: 1250px; margin: 2rem auto; padding: 0 1.5rem; }
    .hero { text-align: center; margin-bottom: 1.8rem; }
    .hero h1 { font-size: 2.5rem; font-weight: 800; background: var(--accent-gradient); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin-bottom: 0.4rem; letter-spacing: -0.02em; }
    .hero p { color: var(--text-muted); font-size: 1.05rem; }

    .tabs-nav { display: flex; gap: 0.8rem; margin-bottom: 1.5rem; border-bottom: 2px solid var(--border); padding-bottom: 0.5rem; justify-content: center; }
    .tab-btn { background: rgba(30, 41, 59, 0.6); color: var(--text-muted); border: 1px solid var(--border); padding: 0.85rem 2rem; border-radius: 0.8rem 0.8rem 0 0; font-size: 1.02rem; font-weight: 700; cursor: pointer; transition: all 0.2s; display: flex; align-items: center; gap: 0.5rem; }
    .tab-btn:hover { background: rgba(56, 189, 248, 0.15); color: var(--accent); }
    .tab-btn.active { background: var(--accent-gradient); color: #0f172a; border-color: var(--accent); box-shadow: 0 -4px 15px rgba(56, 189, 248, 0.35); }

    .tab-content { display: none; }
    .tab-content.active { display: block; }

    .loading-card { background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(20px); border: 2px solid var(--accent); padding: 2.5rem 2rem; border-radius: 1.2rem; text-align: center; margin-bottom: 2rem; box-shadow: 0 0 40px rgba(56, 189, 248, 0.35); display: none; }
    .robot-icon { font-size: 3.8rem; margin-bottom: 1rem; animation: pulseBounce 1.2s infinite alternate; }
    @keyframes pulseBounce { 0% { transform: translateY(0) scale(1); } 100% { transform: translateY(-14px) scale(1.1); } }
    .loading-title { font-size: 1.4rem; font-weight: 800; color: #fff; margin-bottom: 0.6rem; }
    .loading-aviso { margin-top: 1.2rem; padding: 0.8rem 1rem; border-radius: 0.6rem; background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.4); color: #fbbf24; font-size: 0.92rem; font-weight: 600; line-height: 1.4; }
    .loading-step { font-size: 1.05rem; color: var(--accent); font-weight: 700; margin-bottom: 1.4rem; min-height: 1.6rem; transition: opacity 0.2s; }
    .progress-bar { width: 100%; height: 10px; background: #060911; border-radius: 6px; overflow: hidden; position: relative; border: 1px solid var(--border); }
    .progress-fill { height: 100%; width: 45%; background: var(--accent-gradient); border-radius: 6px; position: absolute; animation: progressAnim 1.6s infinite ease-in-out; }
    @keyframes progressAnim { 0% { left: -45%; width: 45%; } 50% { left: 25%; width: 65%; } 100% { left: 100%; width: 45%; } }

    .search-box { background: var(--card-bg); backdrop-filter: blur(12px); padding: 1.5rem; border-radius: 1.2rem; border: 1px solid var(--border); margin-bottom: 2rem; box-shadow: 0 20px 40px -15px rgba(0,0,0,0.6); }
    .search-form { display: flex; gap: 0.75rem; }
    .search-form.vertical { display: flex; flex-direction: column; }
    .search-input { flex: 1; padding: 1rem 1.4rem; background: #060911; border: 1px solid var(--border); border-radius: 0.8rem; color: #fff; font-size: 1.05rem; outline: none; transition: all 0.2s; font-weight: 500; }
    .search-input:focus { border-color: var(--accent); box-shadow: 0 0 20px rgba(56, 189, 248, 0.25); }
    .btn-search { padding: 1rem 2.2rem; background: var(--accent-gradient); color: #0f172a; font-weight: 800; font-size: 1.02rem; border: none; border-radius: 0.8rem; cursor: pointer; transition: all 0.2s; display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; box-shadow: 0 4px 15px rgba(56, 189, 248, 0.3); }
    .btn-search:hover { transform: translateY(-2px); box-shadow: 0 6px 22px rgba(56, 189, 248, 0.45); }

    .quick-chips { display: flex; gap: 0.6rem; align-items: center; margin-top: 1rem; flex-wrap: wrap; }
    .chip-label { font-size: 0.8rem; color: var(--text-muted); font-weight: 600; }
    .chip-btn { background: rgba(15, 23, 42, 0.8); color: var(--accent); border: 1px solid var(--border); padding: 0.35rem 0.8rem; border-radius: 0.5rem; font-size: 0.82rem; font-weight: 600; cursor: pointer; text-decoration: none; transition: all 0.2s; }
    .chip-btn:hover { background: var(--accent); color: #0f172a; }
    .btn-detalle { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; white-space: nowrap; padding: 0.5rem 1rem; border-radius: 0.55rem; font-size: 0.82rem; font-weight: 700; color: #0f172a; background: var(--accent-gradient); text-decoration: none; box-shadow: 0 2px 8px rgba(56, 189, 248, 0.25); transition: transform 0.15s, box-shadow 0.15s; }
    .btn-detalle:hover { transform: translateY(-1px); box-shadow: 0 4px 14px rgba(56, 189, 248, 0.45); }
    .btn-detalle:active { transform: translateY(0); }
    .btn-detalle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .btn-detalle span { transition: transform 0.15s; }
    .btn-detalle:hover span { transform: translateX(3px); }

    .batch-card { background: var(--card-bg); backdrop-filter: blur(12px); padding: 2rem; border-radius: 1.2rem; border: 1px solid var(--border); margin-bottom: 2rem; }
    .batch-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 1px solid var(--border); padding-bottom: 1rem; }
    .batch-title { font-size: 1.35rem; font-weight: 800; color: #fff; }

    .table-container { overflow-x: auto; }
    .batch-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 0.92rem; }
    .batch-table th { background: var(--card-inner); color: var(--text-muted); padding: 1rem 1.2rem; font-weight: 700; text-transform: uppercase; font-size: 0.78rem; border-bottom: 1px solid var(--border); letter-spacing: 0.05em; }
    .batch-table td { padding: 1.1rem 1.2rem; border-bottom: 1px solid var(--border); color: #e2e8f0; vertical-align: middle; }
    .batch-table tr:hover { background: rgba(56, 189, 248, 0.04); }

    .kpi-grid { display: grid; grid-template-columns: 1fr 2fr; gap: 1.5rem; margin-bottom: 2rem; }
    @media (max-width: 900px) {
      .kpi-grid { grid-template-columns: 1fr; }
    }
    
    .kpi-card { background: var(--card-bg); backdrop-filter: blur(12px); padding: 1.8rem 2rem; border-radius: 1.2rem; border: 1px solid var(--border); position: relative; overflow: hidden; transition: transform 0.2s; display: flex; flex-direction: column; justify-content: space-between; }
    .kpi-card:hover { transform: translateY(-2px); }
    .kpi-card.sentencia-no { border-left: 6px solid var(--warning); }
    .kpi-card.sentencia-si { border-left: 6px solid var(--success); }
    .kpi-card.medida-vigente { border-left: 6px solid var(--success); box-shadow: inset 0 0 30px rgba(16, 185, 129, 0.05); }
    .kpi-tag.orange { background: rgba(251, 146, 60, 0.15); color: #fb923c; border: 1px solid rgba(251, 146, 60, 0.3); }
    .resumen-rapido { grid-column: 1 / -1; background: var(--card-bg); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 1.2rem; padding: 1.6rem 1.8rem; display: flex; flex-direction: column; gap: 1rem; }
    .resumen-rapido h2 { margin: 0; font-size: 0.82rem; letter-spacing: 0.1em; color: var(--accent); font-weight: 800; }
    .rr-fila { display: flex; gap: 0.9rem; align-items: flex-start; font-size: 1rem; color: #e2e8f0; line-height: 1.5; }
    .rr-fila .kpi-tag { margin: 0.1rem 0 0; flex: 0 0 auto; min-width: 6.5rem; text-align: center; }
    .rr-paso { display: flex; flex-wrap: wrap; align-items: center; gap: 0.8rem; padding: 1rem 1.1rem; border-radius: 0.9rem; background: rgba(15, 23, 42, 0.7); border: 1px solid var(--border); }
    .rr-paso span { flex: 1 1 320px; color: #e2e8f0; }
    .rr-btn { min-height: 44px; padding: 0 1.1rem; border-radius: 0.7rem; font: inherit; font-weight: 700; cursor: pointer; border: 1px solid var(--border); background: transparent; color: #e2e8f0; }
    .rr-btn.primario { background: var(--accent); color: #0b1220; border-color: var(--accent); }
    @media (max-width: 640px) { .rr-fila { flex-direction: column; gap: 0.3rem; } }
    .franja-datos { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 0.6rem 2rem; align-items: center; padding: 0.9rem 1.3rem; border-radius: 0.9rem; background: var(--card-bg); border: 1px solid var(--border); color: #cbd5e1; font-size: 0.95rem; }
    .franja-datos strong { color: #fff; }
    .memoria-card { grid-column: 1 / -1; }
    .memoria-lista { list-style: none; margin: 0.4rem 0 0; padding: 0; display: flex; flex-direction: column; }
    .memoria-lista li { padding: 0.7rem 0; border-bottom: 1px solid var(--border); color: #e2e8f0; }
    .memoria-lista li:last-child { border-bottom: 0; }
    .memoria-lista .fecha { display: block; font-size: 0.8rem; color: var(--text-muted); margin-top: 0.15rem; }
    .crono-filtros { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.4rem 0 1rem; }
    .crono-chip { min-height: 40px; padding: 0 0.95rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: #e2e8f0; font: inherit; font-size: 0.88rem; cursor: pointer; }
    .crono-chip[aria-pressed="true"] { background: var(--accent); color: #0b1220; border-color: var(--accent); font-weight: 800; }
    .crono-item { display: flex; gap: 0.9rem; padding: 0.8rem 0; border-bottom: 1px solid var(--border); }
    .crono-item[hidden], #cronoLista [hidden] { display: none !important; }
    .crono-fecha { flex: 0 0 8.5rem; font-size: 0.85rem; color: var(--text-muted); }
    .crono-punto { flex: 0 0 auto; width: 10px; height: 10px; margin-top: 0.45rem; border-radius: 50%; background: #475569; }
    .crono-item.hito .crono-punto { background: var(--accent); box-shadow: 0 0 0 4px rgba(56,189,248,0.15); }
    .crono-cuerpo { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 0.2rem; }
    .crono-tipo { font-size: 0.78rem; font-weight: 800; color: var(--text-muted); letter-spacing: 0.03em; text-transform: uppercase; }
    .crono-item.hito .crono-tipo { color: var(--accent); }
    .crono-texto { color: #e2e8f0; font-size: 0.93rem; overflow-wrap: anywhere; }
    .crono-texto summary { cursor: pointer; list-style: none; }
    .crono-texto summary::-webkit-details-marker { display: none; }
    .crono-texto summary .mas { color: var(--accent); font-weight: 700; white-space: nowrap; }
    .crono-meta { font-size: 0.8rem; color: var(--text-muted); }
    .crono-meta a { color: var(--accent); }
    @media (max-width: 640px) { .crono-item { flex-wrap: wrap; } .crono-fecha { flex-basis: 100%; } }
    .kpi-card.medida-ordenada { border-left: 6px solid var(--warning); }
    .kpi-card.medida-levantada { border-left: 6px solid var(--success); }
    .kpi-card.medida-normal { border-left: 6px solid var(--text-muted); }
    .kpi-card.etapa-card { border-left: 6px solid var(--accent); grid-column: 1 / -1; }
    .kpi-card.abandono-card { border-top: 5px solid var(--purple); grid-column: 1 / -1; }
    .kpi-card.vector-card { border-left: 6px solid #10b981; grid-column: 1 / -1; background: rgba(6, 78, 59, 0.2); }

    .kpi-tag { font-size: 0.78rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; padding: 0.4rem 0.8rem; border-radius: 0.5rem; display: inline-block; margin-bottom: 0.9rem; width: fit-content; }
    .kpi-tag.warning { background: rgba(251, 191, 36, 0.15); color: var(--warning); border: 1px solid rgba(251, 191, 36, 0.3); }
    .kpi-tag.success { background: rgba(16, 185, 129, 0.15); color: var(--success); border: 1px solid rgba(16, 185, 129, 0.3); }
    .kpi-tag.danger { background: rgba(244, 63, 94, 0.15); color: var(--danger); border: 1px solid rgba(244, 63, 94, 0.3); }
    .kpi-tag.muted { background: rgba(148, 163, 184, 0.15); color: var(--text-muted); border: 1px solid rgba(148, 163, 184, 0.3); }
    .kpi-tag.purple { background: rgba(192, 132, 252, 0.15); color: var(--purple); border: 1px solid rgba(192, 132, 252, 0.3); }
    .kpi-tag.accent { background: rgba(56, 189, 248, 0.15); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.3); }

    .kpi-main-title { font-size: 1.45rem; font-weight: 800; color: #fff; margin-bottom: 0.5rem; letter-spacing: -0.01em; }
    .kpi-subtext { font-size: 0.92rem; color: var(--text-muted); margin-top: 0.6rem; line-height: 1.6; }

    .stepper-container { display: flex; align-items: center; justify-content: space-between; margin: 1.2rem 0; background: var(--card-inner); padding: 1rem 1.4rem; border-radius: 0.8rem; border: 1px solid var(--border); position: relative; gap: 0.5rem; flex-wrap: wrap; }
    .step-item { display: flex; flex-direction: column; align-items: center; gap: 0.3rem; flex: 1; min-width: 110px; text-align: center; }
    .step-icon { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.9rem; font-weight: 800; background: #1e293b; color: var(--text-muted); border: 2px solid var(--border); }
    .step-item.active .step-icon { background: var(--accent-gradient); color: #0f172a; border-color: var(--accent); box-shadow: 0 0 12px rgba(56, 189, 248, 0.4); }
    .step-item.completed .step-icon { background: rgba(16, 185, 129, 0.2); color: var(--success); border-color: var(--success); }
    .step-lbl { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; }

    .fechas-grid-cuatro { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-top: 1rem; background: var(--card-inner); padding: 1.1rem 1.3rem; border-radius: 0.8rem; border: 1px solid var(--border); }
    .fecha-item-title { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .fecha-item-val { font-size: 1.1rem; font-weight: 800; color: var(--accent); margin-top: 0.2rem; }

    .ocr-box { background: var(--card-inner); padding: 1.2rem 1.4rem; border-radius: 0.8rem; border-left: 4px solid var(--purple); font-size: 0.95rem; color: #f1f5f9; margin-top: 1rem; line-height: 1.7; border-top: 1px solid var(--border); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); word-break: break-word; }

    .advice-box { background: rgba(56, 189, 248, 0.08); border-left: 4px solid var(--accent); padding: 1rem 1.2rem; border-radius: 0.6rem; font-size: 0.92rem; color: #e2e8f0; margin-top: 1rem; border-top: 1px solid var(--border); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }

    .confianza-badge { font-size: 0.75rem; font-weight: 800; padding: 0.2rem 0.6rem; border-radius: 0.4rem; display: inline-block; }
    .confianza-ALTA { background: rgba(16, 185, 129, 0.2); color: var(--success); }
    .confianza-MEDIA { background: rgba(251, 191, 36, 0.2); color: var(--warning); }
    .confianza-BAJA { background: rgba(244, 63, 94, 0.2); color: var(--danger); }

    .abandono-gauge-container { margin: 1.2rem 0 0.8rem 0; background: var(--card-inner); padding: 1.3rem; border-radius: 0.9rem; border: 1px solid var(--border); }
    .gauge-header { display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.5rem; }
    .gauge-track { width: 100%; height: 10px; background: #060911; border-radius: 10px; overflow: hidden; position: relative; }
    .gauge-bar { height: 100%; border-radius: 10px; transition: width 1s ease-in-out; }

    .abandono-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1.2rem; margin-top: 1.2rem; background: var(--card-inner); padding: 1.3rem; border-radius: 0.9rem; border: 1px solid var(--border); }
    .abandono-item-title { font-size: 0.8rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .abandono-item-val { font-size: 1.25rem; font-weight: 800; color: #fff; margin-top: 0.25rem; }

    .disclaimer-box { font-size: 0.82rem; color: var(--text-muted); background: rgba(15, 23, 42, 0.7); padding: 0.9rem 1.2rem; border-radius: 0.6rem; border: 1px dashed var(--border); margin-top: 1.2rem; line-height: 1.5; }

    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 1.2rem; margin-bottom: 2rem; }
    .stat-pill { background: var(--card-bg); backdrop-filter: blur(12px); padding: 1.4rem; border-radius: 1rem; border: 1px solid var(--border); text-align: center; }
    .stat-num { font-size: 2.2rem; font-weight: 800; color: var(--accent); }
    .stat-num.danger { color: var(--danger); }
    .stat-lbl { color: var(--text-muted); font-size: 0.82rem; font-weight: 700; text-transform: uppercase; margin-top: 0.3rem; letter-spacing: 0.05em; }

    .card { background: var(--card-bg); backdrop-filter: blur(12px); padding: 2rem; border-radius: 1.2rem; border: 1px solid var(--border); margin-bottom: 2rem; box-shadow: 0 10px 30px -10px rgba(0,0,0,0.3); }
    .card-title { font-size: 1.25rem; font-weight: 800; margin-bottom: 1.3rem; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 0.9rem; }
    
    .btn-copy { background: rgba(56, 189, 248, 0.15); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.3); padding: 0.45rem 1rem; border-radius: 0.5rem; font-size: 0.85rem; font-weight: 700; cursor: pointer; transition: all 0.2s; }
    .btn-copy:hover { background: var(--accent); color: #0f172a; }

    .ai-box { line-height: 1.8; color: #cbd5e1; font-size: 1.02rem; font-weight: 400; }
    .ai-box strong { color: var(--accent); font-weight: 700; }

    .timeline { display: flex; flex-direction: column; gap: 1.1rem; }
    .timeline-item { background: var(--card-inner); padding: 1.3rem 1.5rem; border-radius: 0.8rem; border-left: 4px solid var(--accent); border-top: 1px solid var(--border); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
    .timeline-header { display: flex; justify-content: space-between; font-size: 0.88rem; color: var(--text-muted); margin-bottom: 0.5rem; font-weight: 600; }
    .timeline-title { font-weight: 600; color: #fff; font-size: 1rem; line-height: 1.6; }
    .badge { display: inline-block; padding: 0.3rem 0.7rem; border-radius: 0.5rem; font-size: 0.78rem; font-weight: 700; background: #1e293b; color: var(--accent); border: 1px solid var(--border); }

    .footer { text-align: center; color: var(--text-muted); font-size: 0.88rem; margin-top: 3.5rem; padding-bottom: 2rem; }
  </style>
</head>
<body>

  <!-- BARRA DE NAVEGACIÓN SUPERIOR -->
  <nav class="navbar">
    <a href="/" class="brand">
      <div class="brand-logo">⚖️</div>
      <span>Agente Judicial SATJE</span>
    </a>
    <div class="nav-actions">
      <div class="proveedor-control">
        <label for="proveedorIA">Proveedor de IA</label>
        <select id="proveedorIA" onchange="window.cambiarProveedorIA()" aria-describedby="proveedorIAEstado">
          ${proveedoresIA.openai ? '' : '<option value="" disabled selected>Elige un proveedor</option>'}
          <option value="openai"${proveedoresIA.openai ? '' : ' disabled'}>OpenAI${proveedoresIA.openai ? '' : ' (sin configurar)'}</option>
          <option value="deepseek"${proveedoresIA.deepseek ? '' : ' disabled'}>DeepSeek${proveedoresIA.deepseek ? '' : ' (no habilitado)'}</option>
        </select>
      </div>
      <div class="status-pill">
        <div class="status-dot"></div>
        <span>API SATJE En Vivo</span>
      </div>
    </div>
  </nav>

  <!-- CONTENIDO PRINCIPAL DEL DASHBOARD (DIRECTO Y ACCESIBLE) -->
  <div id="mainContentContainer" style="display:block;">
    <div class="container">
      <div class="hero">
        <h1>Dashboard Procesal de Inteligencia Judicial</h1>
        <p>Plataforma Executive para Análisis Individual y Consulta en Lote</p>
        <p id="proveedorIAEstado" role="status" style="font-size:.85rem;">La IA del chat, resumen y cuantía utiliza el proveedor seleccionado. No se cambia automáticamente.</p>
      </div>

      <!-- PESTAÑAS SUPERIORES DE NAVEGACIÓN (INDIVIDUAL VS LOTE) -->
      <div class="tabs-nav">
        <button id="tabBtnIndividual" class="tab-btn ${!esLote ? 'active' : ''}" type="button" onclick="window.selectTab('individual')">
          🔍 Consulta Individual de Proceso
        </button>
        <button id="tabBtnLote" class="tab-btn ${esLote ? 'active' : ''}" type="button" onclick="window.selectTab('lote')">
          📋 Consulta en Lote (Matriz Resumen)
        </button>
        <button id="tabBtnSupervisor" class="tab-btn" type="button" onclick="window.selectTab('supervisor')">
          🗂️ Lote Supervisor (por Cédula)
        </button>
      </div>

      <!-- TARJETA DE CARGA ESTÁTICA EN DOM -->
      <div id="loadingOverlay" class="loading-card">
        <div class="robot-icon">🤖</div>
        <div class="loading-title">El Agente de Inteligencia Judicial está procesando la solicitud...</div>
        <div class="loading-step" id="loadingStep">🔍 Conectando con los servidores del SATJE...</div>
        <div class="progress-bar">
          <div class="progress-fill"></div>
        </div>
        <div id="loadingAviso" class="loading-aviso" style="display:none;"></div>
      </div>

      <!-- PESTAÑA 1: CONSULTA INDIVIDUAL -->
      <div id="tab-individual" class="tab-content" style="display: ${!esLote ? 'block' : 'none'};">
        <div class="search-box">
          <form class="search-form" id="formSearchIndividual" method="GET" action="/" onsubmit="activarModalCarga('🔍 Consultando causa individual...');">
            <input type="text" name="causa" class="search-input" id="inputSearchIndividual" placeholder="Ingresa un número de causa (ej: 01333-2025-08870 o 01333-2023-10725)" value="${escapeHtml(!esLote ? causa : '')}" required />
            <button type="submit" class="btn-search" id="btnSubmitIndividual">
              <span>Consultar Causa</span>
            </button>
          </form>
          <div class="quick-chips">
            <span class="chip-label">Ejemplos Rápidos:</span>
            <a href="/?causa=01333-2025-08870" class="chip-btn chip-link">01333-2025-08870 (Cuenca Civil)</a>
            <a href="/?causa=01333-2023-10725" class="chip-btn chip-link">01333-2023-10725 (Inmueble 2023)</a>
            <a href="/?causa=01333-2025-08348" class="chip-btn chip-link">01333-2025-08348 (Registral 2025)</a>
          </div>
        </div>

        <!-- CONSULTA POR CEDULA: lista todos los procesos de una persona -->
        <div class="search-box" style="border-left: 4px solid var(--accent);">
          <form class="search-form" id="formSearchCedula" onsubmit="window.buscarProcesosPorCedula(event)">
            <input type="text" class="search-input" id="inputSearchCedula" placeholder="Ingresa una cédula (ej: 0104270855)" inputmode="numeric" maxlength="10" required />
            <button type="submit" class="btn-search">
              <span>🔎 Consultar Procesos por Cédula</span>
            </button>
          </form>
          <div class="quick-chips">
            <span class="chip-label">Muestra todos los procesos donde la persona es actora o demandada.</span>
          </div>
          <div id="cedulaResultados" style="margin-top:1rem;"></div>
        </div>

        ${causa && !esLote && satjeSinRespuesta ? `
        <!-- SATJE NO RESPONDIO -->
        <div class="card" id="satjeSinRespuesta" style="border-left: 6px solid #f59e0b; text-align:left;">
          <div class="kpi-tag warning">⏳ EL SATJE NO RESPONDIÓ A TIEMPO</div>
          <p style="font-size:1.05rem; color:#e2e8f0; margin:0.4rem 0 0.8rem;">
            La Función Judicial está respondiendo muy lento y no llegaron los datos del juicio <strong>${escapeHtml(causa)}</strong>.
            <strong>Esto no significa que el juicio no tenga información.</strong>
          </p>
          <p id="reintentoAuto" data-reintentar="1" style="color:var(--text-muted); margin:0 0 0.8rem;">Reintentando automáticamente en unos segundos… lo que ya se alcanzó a bajar queda guardado y la segunda vez suele ser más rápida.</p>
          <button type="button" class="rr-btn primario" onclick="window.reintentarConsulta()">Reintentar ahora</button>
        </div>
        ` : causa && !esLote ? `
        <!-- RESULTADOS INDIVIDUALES -->
        <div class="kpi-grid">

          ${mostrarPanelRag ? `
          <!-- PANEL UPSTASH VECTOR DB & CACHÉ RAG (tecnico: oculto por defecto) -->
          <div class="kpi-card vector-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div class="kpi-tag success">⚡ UPSTASH VECTOR DB — RAG & PRECEDENTES</div>
              <span style="font-size:0.82rem; font-weight:800; color:var(--success);">
                ${vectorDbStatus.activo ? '🟢 RAG VECTORIAL CONECTADO' : '🟡 LISTO PARA CREDENCIALES'}
              </span>
            </div>

            <div class="kpi-main-title" style="font-size:1.35rem; color:#fff;">
              ${vectorDbStatus.activo ? 'Causa Indexada & Búsqueda Semántica de Precedentes Activa' : 'Motor de Búsqueda Vectorial Serverless (Upstash)'}
            </div>

            <p style="font-size:0.95rem; color:#e2e8f0; margin-top:0.4rem;">
              ${vectorDbStatus.activo 
                ? `Esta causa ha sido vectorizada e indexada en Upstash Vector DB. El Agente puede recuperar instantáneamente providencias clave o precedentes jurisprudenciales.` 
                : `Para activar la indexación en tiempo real y el motor RAG de precedentes, agrega <strong>UPSTASH_VECTOR_REST_URL</strong> y <strong>UPSTASH_VECTOR_REST_TOKEN</strong> en las variables de entorno de Vercel.`}
            </p>

            ${vectorDbStatus.precedentes && vectorDbStatus.precedentes.length > 0 ? `
              <div style="margin-top:1rem; background:rgba(15,23,42,0.8); padding:1rem; border-radius:0.7rem; border:1px solid var(--border);">
                <div style="font-size:0.85rem; font-weight:800; color:var(--success); margin-bottom:0.5rem;">🔍 Precedentes / Causas Semánticamente Similares Encontradas:</div>
                ${vectorDbStatus.precedentes.map((p: any) => `
                  <div style="font-size:0.88rem; color:#cbd5e1; margin-bottom:0.4rem;">
                    🔹 <strong>Causa ${escapeHtml(p.metadata?.causa || p.id)}:</strong> ${escapeHtml(p.metadata?.etapa || 'Proceso')} (Similitud: ${Math.round((p.score || 0.9) * 100)}%)
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>` : ''}
          
          ${datosIncompletos ? `
          <div id="avisoIncompleto" class="kpi-card" style="grid-column: 1 / -1; border-left: 6px solid #f59e0b; background: rgba(245,158,11,0.08);">
            <div class="kpi-tag" style="color:#f59e0b;">⚠️ INFORMACIÓN INCOMPLETA</div>
            <p style="font-size:1rem; color:#e2e8f0; margin-top:0.4rem;">
              ${faltaPrincipal
                ? 'El SATJE devolvió <strong>solo parte del expediente</strong> (falta el juzgado principal): la etapa, la alerta y la cronología <strong>no son confiables</strong> todavía.'
                : 'El SATJE no respondió completo para esta causa: pueden faltar actuaciones, así que la etapa y los demás datos podrían no ser los reales.'}
            </p>
            <p id="reintentoAuto" data-reintentar="1" style="color:var(--text-muted); margin:0.3rem 0 0.6rem;">Reintentando automáticamente en unos segundos…</p>
            <button type="button" class="rr-btn primario" style="width:fit-content;" onclick="window.reintentarConsulta()">Reintentar ahora</button>
          </div>` : ''}

          <!-- RESUMEN EN 10 SEGUNDOS -->
          <section class="resumen-rapido" aria-labelledby="rrTitulo">
            <h2 id="rrTitulo">RESUMEN EN 10 SEGUNDOS${datosIncompletos ? ' · PROVISIONAL (DATOS INCOMPLETOS)' : ''}</h2>
            ${resumenRapido.filas.map((f) => `
            <div class="rr-fila">
              <span class="kpi-tag ${claseTono[f.tono]}">${escapeHtml(f.etiqueta)}</span>
              <span><strong>${escapeHtml(f.tema)}:</strong> ${escapeHtml(f.texto)}</span>
            </div>`).join('')}
            <div class="rr-paso">
              <span><strong style="color:var(--accent);">Siguiente paso sugerido:</strong> ${escapeHtml(resumenRapido.siguientePaso.texto)}</span>
              <button type="button" class="rr-btn primario" onclick="window.usarPromptChip(${escapeHtml(jsString(resumenRapido.siguientePaso.promptChat))})">Hacerlo con el chat</button>
              <button type="button" class="rr-btn" onclick="window.toggleChat(event)">Preguntar al chat</button>
            </div>
            <span style="font-size:0.82rem; color:var(--text-muted);">Sugerencia automática a partir de los datos del SATJE. Verificar antes de presentar escritos.</span>
          </section>

          <!-- GUIA DE AUDIENCIA -->
          <div class="rr-paso" style="${hayAudiencia ? 'border:1px solid var(--accent); border-radius:0.9rem; padding:0.8rem 1rem;' : ''}">
            <span>${hayAudiencia ? '<strong style="color:var(--accent);">📅 Hay audiencia convocada.</strong> Prepara la guía que la abogada lleva a la audiencia.' : 'Guía para la audiencia única (borrador en Word).'}</span>
            <a class="rr-btn${hayAudiencia ? ' primario' : ''}" style="display:inline-flex; align-items:center; text-decoration:none;" href="/?action=guia-audiencia&causa=${encodeURIComponent(causa)}">📝 Preparar guía de audiencia</a>
          </div>

          <!-- PANEL DE CLASIFICACIÓN DE ETAPA PROCESAL -->
          <div class="kpi-card etapa-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div class="kpi-tag accent">📌 CLASIFICACIÓN DE ETAPA PROCESAL</div>
              <span style="font-size:0.82rem; font-weight:800; color:var(--accent);">CÓDIGO: ${etapa.codigoEtapa}</span>
            </div>

            <div class="kpi-main-title" style="font-size:1.6rem; color:var(--accent);">
              ${escapeHtml(etapa.etapaGeneral)}
            </div>

            <div style="font-size:1.15rem; font-weight:800; color:#fff; margin-top:0.4rem;">
              🔹 Etapa Específica: <span style="color:#e2e8f0;">${escapeHtml(etapa.etapaEspecifica)}</span>
            </div>

            <p style="font-size:0.95rem; color:#cbd5e1; margin-top:0.6rem;">${escapeHtml(etapa.explicacion)}</p>

            <div style="display:flex; gap:1.2rem; flex-wrap:wrap; margin-top:0.9rem; padding-top:0.8rem; border-top:1px solid var(--border);">
              <div>
                <div style="font-size:0.75rem; font-weight:800; color:var(--text-muted); letter-spacing:0.04em;">📅 FECHA DE LA ETAPA</div>
                <div style="font-size:1.25rem; font-weight:800; color:#fff;">${etapa.fechaEtapa ? escapeHtml(etapa.fechaEtapa) : '<span style="color:var(--text-muted);">No determinada</span>'}</div>
                ${etapa.fechaEtapa && etapa.hitoEtapa ? `<div style="font-size:0.78rem; color:var(--text-muted);">según: ${escapeHtml(etapa.hitoEtapa)}</div>` : ''}
              </div>
              <div>
                <div style="font-size:0.75rem; font-weight:800; color:var(--text-muted); letter-spacing:0.04em;">📥 FECHA DE INGRESO (DEMANDA)</div>
                <div style="font-size:1.25rem; font-weight:800; color:#fff;">${fechaIngresoCausa ? escapeHtml(fechaIngresoCausa) : '<span style="color:var(--text-muted);">No disponible</span>'}</div>
                ${fechaIngresoCausa ? '<div style="font-size:0.78rem; color:var(--text-muted);">primera actuación en SATJE</div>' : ''}
              </div>
            </div>
          </div>

          ${poseeSentencia ? `
          <!-- PANEL 1: ESTADO DE SENTENCIA -->
          <div class="kpi-card sentencia-si">
            <div>
              <div class="kpi-tag success">🟢 Sentencia Emitida</div>
              <div class="kpi-main-title">Sentencia emitida en la causa</div>
            </div>
            <div>
              ${fechaSentencia ? `<div class="kpi-date-badge">📅 Fecha de sentencia: ${escapeHtml(fechaLegible(fechaSentencia, false) || fechaSentencia)}</div>` : ''}
            </div>
          </div>` : ''}

          <!-- DATOS SECUNDARIOS EN UNA FRANJA -->
          <div class="franja-datos" aria-label="Otros datos">
            ${poseeSentencia ? '' : '<span><strong>Sentencia:</strong> aún no</span>'}
            <span><strong>Resoluciones:</strong> ${resolucionesCount}</span>
            ${mostrarValorDemanda ? `<span style="flex:1 1 320px;"><strong>Valor de la demanda:</strong> <span id="valorDemandaBox" data-ia-disponible="${resumenPendiente ? '1' : '0'}">No consultado.</span>
              <button type="button" class="btn-copy" onclick="window.cargarValorDemanda()"${resumenPendiente ? '' : ' disabled'}>Consultar con IA</button></span>` : ''}
          </div>

          <!-- PANEL 2: MEDIDA CAUTELAR, STEPPER DE CICLO DE VIDA Y DETECTOR DE LAS 4 FECHAS -->
          <div class="kpi-card ${cautelar.medidaDetectada ? (cautelar.estadoCicloVida === 'INSCRIPCION_CONFIRMADA' ? 'medida-vigente' : (cautelar.estadoCicloVida === 'LEVANTADA' ? 'medida-levantada' : 'medida-ordenada')) : 'medida-normal'}"${poseeSentencia ? '' : ' style="grid-column: 1 / -1;"'}>
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div class="kpi-tag ${estadoBadgeClass[cautelar.estadoCicloVida] || 'muted'}">
                  ${estadoTextos[cautelar.estadoCicloVida] || '⚪ Sin Medida Cautelar'}
                </div>
                ${cautelar.medidaDetectada ? `<span class="confianza-badge confianza-${cautelar.confianza}">CONFIANZA ${cautelar.confianza}</span>` : ''}
              </div>

              <div class="kpi-main-title">
                ${cautelar.medidaDetectada ? escapeHtml(cautelar.tipoMedida) : 'Sin Registro de Medida Cautelar'}
              </div>

              ${cautelar.medidaDetectada ? `
                <div style="font-size:0.88rem; color:var(--text-muted); margin-bottom:0.5rem;">
                  🏛️ Institución Ejecutora: <strong>${escapeHtml(cautelar.institucionEjecutora)}</strong>
                </div>

                <!-- STEPPER DE CICLO DE VIDA -->
                <div class="stepper-container">
                  <div class="step-item ${cautelar.fechaOrdenJudicial ? 'completed' : ''}">
                    <div class="step-icon">1</div>
                    <div class="step-lbl">Ordenada</div>
                  </div>
                  <div class="step-item ${cautelar.fechaOficio ? 'completed' : (cautelar.estadoCicloVida === 'OFICIADA' ? 'active' : '')}">
                    <div class="step-icon">2</div>
                    <div class="step-lbl">Oficiada</div>
                  </div>
                  <div class="step-item ${cautelar.estadoCicloVida === 'INSCRIPCION_CONFIRMADA' ? 'active' : ''}">
                    <div class="step-icon">3</div>
                    <div class="step-lbl">Inscrita</div>
                  </div>
                  <div class="step-item ${cautelar.estadoCicloVida === 'LEVANTADA' ? 'completed' : ''}">
                    <div class="step-icon">4</div>
                    <div class="step-lbl">Levantada</div>
                  </div>
                </div>

                <!-- DESGLOSE EXPLICITO DE LAS 4 FECHAS PROCESALES -->
                <div class="fechas-grid-cuatro">
                  <div>
                    <div class="fecha-item-title">1. Orden Judicial (Juez)</div>
                    <div class="fecha-item-val">${escapeHtml(cautelar.fechaOrdenJudicial || 'Pendiente')}</div>
                  </div>
                  <div>
                    <div class="fecha-item-title">2. Oficio Emitido</div>
                    <div class="fecha-item-val" style="color:var(--accent);">${escapeHtml(cautelar.fechaOficio || 'Pendiente')}</div>
                  </div>
                  <div>
                    <div class="fecha-item-title">3. Inscripción Real Registral</div>
                    <div class="fecha-item-val" style="color:${cautelar.fechaInscripcion || cautelar.estadoCicloVida === 'INSCRIPCION_CONFIRMADA' ? 'var(--danger)' : 'var(--text-muted)'};">${escapeHtml(cautelar.fechaInscripcion || (cautelar.estadoCicloVida === 'INSCRIPCION_CONFIRMADA' ? 'Inscrita (fecha no digitalizada)' : 'No confirmada'))}</div>
                  </div>
                  <div>
                    <div class="fecha-item-title">4. Registro en SATJE</div>
                    <div class="fecha-item-val">${escapeHtml(cautelar.fechaActuacionSatje || 'Pendiente')}</div>
                  </div>
                </div>

                <div class="ocr-box">
                  🔍 <strong>Evidencia y Razón Registral:</strong><br/>
                  ${escapeHtml(cautelar.evidenciaTextual)}
                  ${cautelar.numeroRepertorio ? `<br/><br/>📌 <strong>N° Repertorio / Registro:</strong> ${escapeHtml(cautelar.numeroRepertorio)}` : ''}
                  ${cautelar.fuente.archivo ? `<br/>📎 <strong>Documento Adjunto SATJE:</strong> ${escapeHtml(cautelar.fuente.archivo)}` : ''}
                </div>

                <div class="advice-box">
                  💡 <strong>Estrategia Legal Sugerida:</strong> ${escapeHtml(cautelar.recomendacionEstrategica)}
                </div>
              ` : `
                <div class="kpi-subtext">No se detectaron inscripciones de embargo, prohibición de enajenar o retención en las actuaciones ni adjuntos.</div>
              `}
            </div>
          </div>

          <!-- PANEL 3: ALERTA PREVENTIVA DE ABANDONO PROCESAL (COGEP ART. 245, 246, 247) -->
          <div class="kpi-card abandono-card" style="border-top-color: ${colorTono[tonoAbandono]};">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div class="kpi-tag ${claseTono[tonoAbandono]}">
                ${escapeHtml(etiquetaAbandono)}
              </div>
              <span style="font-size:0.82rem; font-weight:700; color:var(--text-muted);">Sustento Legal: COGEP Art. 245 - 247</span>
            </div>

            <div class="kpi-main-title">
              ⏱️ Sistema de Alerta Preventiva de Abandono Procesal
            </div>

            <p style="font-size:0.98rem; color:#cbd5e1; margin-top:0.4rem;">${escapeHtml(abandono.explicacion)}</p>

            ${abandono.diasRestantes <= 180 && abandono.diasRestantes >= 0 ? `
            <div class="abandono-gauge-container">
              <div class="gauge-header">
                <span>HOLGURA PROCESAL (6 MESES)</span>
                <span>${abandono.diasRestantes} Días Restantes</span>
              </div>
              <div class="gauge-track">
                <div class="gauge-bar" style="width: ${abandono.porcentajeGauge}%; background: ${abandono.diasRestantes < 30 ? 'var(--danger)' : (abandono.diasRestantes < 60 ? 'var(--warning)' : 'var(--success)')};"></div>
              </div>
            </div>
            ` : ''}

            ${abandono.relojDeprecatorioInfo ? `
              <div style="font-size:0.88rem; color:var(--accent); font-weight:700; margin-top:0.6rem;">
                ${escapeHtml(abandono.relojDeprecatorioInfo)}
              </div>
            ` : ''}

            <div class="abandono-stats">
              <div>
                <div class="abandono-item-title">Última Actuación Útil</div>
                <div class="abandono-item-val">📅 ${escapeHtml(abandono.fechaUltimaActuacion)}</div>
              </div>
              <div>
                <div class="abandono-item-title">Límite Abandono (6 Meses)</div>
                <div class="abandono-item-val">📅 ${escapeHtml(abandono.fechaReferencialAbandono)}</div>
              </div>
              <div>
                <div class="abandono-item-title">Días Restantes Procesales</div>
                <div class="abandono-item-val" style="color: ${abandono.diasRestantes < 30 ? 'var(--danger)' : (abandono.diasRestantes < 60 ? 'var(--warning)' : 'var(--success)')}">
                  ${abandono.diasRestantes > 500 ? 'N/A' : (abandono.diasRestantes + ' Días')}
                </div>
              </div>
            </div>

            <div class="disclaimer-box">
              ⚠️ <strong>Disclaimer Jurídico Obligatorio:</strong> Indicador preventivo de posible inactividad procesal. No constituye una determinación jurídica ni reemplaza la revisión profesional del expediente.
            </div>

            ${abandono.nivel === 'abandonada' ? `
            <div style="margin-top:0.9rem; padding:0.9rem; background:rgba(15,23,42,0.6); border:1px solid var(--border); border-radius:0.6rem;">
              <div style="font-size:0.9rem; font-weight:800; color:#fff; margin-bottom:0.4rem;">🔎 ¿Se reinició con un número de proceso nuevo?</div>
              <p style="font-size:0.85rem; color:var(--text-muted); margin-bottom:0.6rem;">SATJE no vincula un proceso abandonado con la demanda nueva que lo reemplaza. Ingresa la cédula del actor o demandado para buscar posibles causas de reinicio (mismo asunto, fecha posterior al abandono).</p>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                <input id="reinicioCedulaInput" type="text" placeholder="Cédula (ej. 0104270855)" style="flex:1; min-width:180px; padding:0.55rem 0.8rem; border-radius:0.5rem; border:1px solid var(--border); background:#0f172a; color:#fff; font-size:0.9rem;" />
                <button type="button" class="btn-copy" onclick="window.buscarReinicioAbandono()">Buscar reinicio</button>
              </div>
              <div id="reinicioResultados" style="margin-top:0.7rem; font-size:0.88rem;"></div>
            </div>
            ` : ''}
          </div>

        </div>

        <!-- MÉTRICAS DE CONTEO -->
        <div class="stats-row">
          <div class="stat-pill">
            <div class="stat-num">${total}</div>
            <div class="stat-lbl">Total Actuaciones</div>
          </div>
          <div class="stat-pill">
            <div class="stat-num">${medidasCount}</div>
            <div class="stat-lbl">Medidas cautelares</div>
          </div>
          <div class="stat-pill">
            <div class="stat-num">${resolucionesCount}</div>
            <div class="stat-lbl">Resoluciones</div>
          </div>
        </div>

        <!-- MEMORIA DEL JUICIO -->
        <section class="card memoria-card" aria-labelledby="memTitulo">
          <div class="card-title">
            <span id="memTitulo">📝 Lo que ya sabemos de este juicio</span>
            <button type="button" class="btn-copy" onclick="window.prepararChat('Guarda en memoria que ')">+ Agregar nota</button>
          </div>
          ${notasMemoria.length ? `
          <ul class="memoria-lista">
            ${notasMemoria.map((n) => `<li>${escapeHtml(n.texto)}<span class="fecha">${escapeHtml(fechaLegible(n.fecha, false))}</span></li>`).join('')}
          </ul>` : `<p style="color:var(--text-muted); margin:0.3rem 0 0;">Todavía no hay notas guardadas. Cuando el chat confirme algo importante, o tú le pidas guardarlo, aparecerá aquí.</p>`}
        </section>

        <!-- ANÁLISIS DE IA -->
        <div class="card">
          <div class="card-title">
            <span>🤖 Análisis de la IA</span>
            <button type="button" class="btn-copy" onclick="window.cargarResumenIA()"${resumenPendiente ? '' : ' disabled'}>Generar con IA</button>
            <button type="button" class="btn-copy" onclick="copiarResumenIA()">📋 Copiar</button>
          </div>
          <div class="ai-box" id="resumenIaText" data-ia-disponible="${resumenPendiente ? '1' : '0'}">${
            resumenPendiente ? "Pulsa Generar con IA para usar el proveedor seleccionado." : resumenHTML
          }</div>
        </div>

        <!-- LÍNEA DE TIEMPO PROCESAL -->
        ${actuaciones.length > 0 ? `
        <section class="card" aria-labelledby="cronoTitulo">
          <div class="card-title"><span id="cronoTitulo">📜 Cronología</span><span style="font-size:0.85rem; color:var(--text-muted); font-weight:600;">${actuaciones.length} actuaciones${total > actuaciones.length ? ` de ${total}` : ''}</span></div>
          <div class="crono-filtros" role="group" aria-label="Filtrar cronología">
            <button type="button" class="crono-chip" aria-pressed="true" data-filtro="todas" onclick="window.filtrarCrono(this)">Todas</button>
            ${juzgadosCrono.length > 1 ? juzgadosCrono.map((j) => `<button type="button" class="crono-chip" aria-pressed="false" data-filtro="j:${escapeHtml(j)}" onclick="window.filtrarCrono(this)">${escapeHtml(j)}</button>`).join('') : ''}
            <button type="button" class="crono-chip" aria-pressed="false" data-filtro="hitos" onclick="window.filtrarCrono(this)">Solo hitos</button>
          </div>
          <ol id="cronoLista" style="list-style:none; margin:0; padding:0;">
            ${actuaciones.map((a: any, i: number) => {
              const texto = String(a.actividad || a.nombreActuacion || a.titulo || a.observacion || 'Actuación judicial');
              const largo = texto.length > 240;
              const hito = esHito(a);
              return `<li class="crono-item${hito ? ' hito' : ''}" data-juzgado="${escapeHtml(juzgadoCorto(a.nombreJudicatura))}" data-hito="${hito ? '1' : '0'}"${i >= VISIBLES_CRONO ? ' hidden data-extra="1"' : ''}>
                <span class="crono-fecha">${escapeHtml(fechaLegible(fechaDe(a)) || 'Sin fecha')}</span>
                <span class="crono-punto" aria-hidden="true"></span>
                <div class="crono-cuerpo">
                  <span class="crono-tipo">${hito ? '★ ' : ''}${escapeHtml(a.tipo || 'Actuación')}</span>
                  <div class="crono-texto">${largo
                    ? `<details><summary>${escapeHtml(texto.slice(0, 220).trim())}… <span class="mas">ver más</span></summary>${escapeHtml(texto)}</details>`
                    : escapeHtml(texto)}</div>
                  <span class="crono-meta">${escapeHtml(juzgadoCorto(a.nombreJudicatura))}${a.nombreArchivo ? ` · 📎 ${escapeHtml(a.nombreArchivo)}` : ''}</span>
                </div>
              </li>`;
            }).join('')}
          </ol>
          ${actuaciones.length > VISIBLES_CRONO ? `<div style="text-align:center; margin-top:1rem;"><button type="button" id="cronoMas" class="rr-btn" onclick="window.verTodaCrono()">Ver las ${actuaciones.length - VISIBLES_CRONO} actuaciones restantes</button></div>` : ''}
        </section>
        ` : ''}
        ` : `
        <div class="card" style="text-align: center; padding: 4rem 2rem;">
          <p style="color: var(--text-muted); font-size: 1.1rem;">Ingresa un número de causa arriba para visualizar la inspección individual detallada.</p>
        </div>
        `}
      </div>

      <!-- PESTAÑA 2: CONSULTA EN LOTE (BATCH) -->
      <div id="tab-lote" class="tab-content" style="display: ${esLote ? 'block' : 'none'};">
        <div class="search-box">
          <form class="search-form vertical" id="formSearchLote" method="GET" action="/" onsubmit="activarModalCarga('📋 Procesando lote de causas...');">
            <label style="font-size:0.88rem; font-weight:700; color:var(--text-muted);">Ingresa la lista de causas (separadas por coma o salto de línea):</label>
            <textarea name="causas" class="search-input" id="inputSearchLote" rows="3" placeholder="Ej: 01333-2025-08870&#10;01333-2023-10725&#10;01333-2024-04697" required>${escapeHtml(esLote ? causa : '')}</textarea>
            <button type="submit" class="btn-search" id="btnSubmitLote" style="align-self:flex-start; margin-top:0.8rem;">
              <span>📋 Ejecutar Consulta en Lote</span>
            </button>
          </form>
          <div class="quick-chips">
            <span class="chip-label">Consulta en Lote de Ejemplo:</span>
            <a href="/?causas=01333-2025-08870,01333-2023-10725,01333-2024-04697" class="chip-btn chip-link">📋 Probar Lote de 3 Causas</a>
          </div>
        </div>

        ${esLote ? `
        <!-- TABLA RESUMEN BATCH -->
        <div class="batch-card">
          <div class="batch-header">
            <div class="batch-title">📋 TABLA RESUMEN DE CONSULTA EN LOTE (${resultadosLote.length} Procesos)</div>
            <button class="btn-copy" onclick="exportarCSV()">📥 Exportar a CSV / Excel</button>
          </div>
          <div class="table-container">
            <table class="batch-table" id="batchTable">
              <thead>
                <tr>
                  <th># Causa / Proceso</th>
                  <th>Etapa Procesal General</th>
                  <th>Etapa Específica</th>
                  <th>Sentencia Emitida</th>
                  <th>Medida Cautelar (Ciclo Vida)</th>
                  <th>Fecha Inscripción</th>
                  <th>Alerta Abandono (COGEP)</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                ${resultadosLote.map((item: any) => `
                  <tr>
                    <td><strong>${escapeHtml(item.causa)}</strong></td>
                    <td><span class="kpi-tag accent">${escapeHtml(item.etapaProcesalGeneral)}</span></td>
                    <td style="font-size:0.85rem;">${escapeHtml(item.etapaProcesalEspecifica)}</td>
                    <td>${item.poseeSentencia ? '🟢 SÍ' : '🔴 NO'}</td>
                    <td><span class="kpi-tag ${estadoBadgeClass[item.estadoCicloVidaMedida] || 'muted'}">${estadoTextos[item.estadoCicloVidaMedida] || '⚪ Sin Medida'}</span></td>
                    <td style="font-weight:700; color:var(--accent);">${escapeHtml(item.fechaInscripcionMedida || (item.estadoCicloVidaMedida === 'INSCRIPCION_CONFIRMADA' ? 'Inscrita (fecha no digitalizada)' : 'No confirmada'))}</td>
                    <td><span class="kpi-tag ${item.alertaAbandonoObjeto.badgeClass}">${escapeHtml(item.alertaAbandono)}</span></td>
                    <td><a href="/?causa=${escapeHtml(item.causa)}" class="btn-detalle chip-link">Ver detalle <span aria-hidden="true">→</span></a></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ` : `
        <div class="card" style="text-align: center; padding: 4rem 2rem;">
          <p style="color: var(--text-muted); font-size: 1.1rem;">Ingresa la lista de causas arriba para generar la Matriz Resumen de Consulta en Lote.</p>
        </div>
        `}
      </div>

      <!-- PESTAÑA 3: LOTE SUPERVISOR (BÚSQUEDA POR CÉDULA) -->
      <div id="tab-supervisor" class="tab-content" style="display: none;">
        <div class="search-box">
          <label style="font-size:0.88rem; font-weight:700; color:var(--text-muted);">Pega las filas copiadas de Excel (cédula, nombres, apellidos, número de operación) — una persona por línea:</label>
          <textarea id="inputSupervisorLote" class="search-input" rows="6" placeholder="0104270855&#9;PEREZ&#9;JUAN&#9;OP-12345&#10;0912345678&#9;LOPEZ&#9;MARIA&#9;OP-67890" style="font-family: monospace; white-space: pre;"></textarea>
          <button type="button" class="btn-search" id="btnSubmitSupervisor" style="align-self:flex-start; margin-top:0.8rem;" onclick="window.ejecutarLoteSupervisor()">
            <span>🗂️ Ejecutar Consulta en Lote por Cédula</span>
          </button>
          <p style="font-size:0.82rem; color:var(--text-muted); margin-top:0.5rem;">Determina el <strong>último juicio vigente</strong> por persona (excluye causas ya sentenciadas o declaradas en abandono).</p>
        </div>

        <div id="supervisorMensaje"></div>

        <div id="supervisorResultadosBox" style="display:none;">
          <div class="batch-card">
            <div class="batch-header">
              <div class="batch-title" id="supervisorTitulo"></div>
              <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                <button type="button" class="btn-copy" id="btnSupervisorCancelar" style="display:none;" onclick="window.cancelarLoteSupervisor()">⏹ Cancelar</button>
                <button type="button" class="btn-copy" id="btnSupervisorReintentar" style="display:none;" onclick="window.reintentarLoteSupervisor()">🔁 Reintentar pendientes y con error</button>
                <button type="button" class="btn-copy" onclick="exportarCSVTabla('supervisorTable', 'Lote_Supervisor_SATJE.csv')">📥 Exportar a CSV / Excel</button>
              </div>
            </div>
            <div style="height:8px; background:rgba(148,163,184,0.2); border-radius:999px; overflow:hidden; margin:0.9rem 0 0.4rem;">
              <div id="supervisorBarra" style="height:100%; width:0%; background:var(--accent-gradient); transition:width 0.3s;"></div>
            </div>
            <div id="supervisorProgresoTexto" style="font-size:0.85rem; color:var(--text-muted); margin-bottom:0.8rem;"></div>
            <div class="table-container">
              <table class="batch-table" id="supervisorTable">
                <thead>
                  <tr>
                    <th>Cédula</th><th>Nombres</th><th>Apellidos</th><th>N° Operación</th>
                    <th>N° Proceso Vigente</th><th>Etapa Procesal General</th><th>Etapa Procesal</th>
                    <th>F. Inscripción Medida Cautelar</th><th>Unidad Judicial Deprecada Deudor</th>
                    <th>Fecha Calificación Deprecatorio DEU</th><th>Unidad Judicial Deprecada Garante</th>
                    <th>Fecha Calificación Deprecatorio GAR</th><th>Fecha de Etapa</th><th>Advertencia</th><th>Acción</th>
                  </tr>
                </thead>
                <tbody id="supervisorTbody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="footer">
        Powered by Cloudflare / Vercel & OpenAI • Ecuador Judicial API Engine
      </div>
    </div>
  </div>

  <!-- WIDGET DE CHAT LEGAL DE INTELIGENCIA ARTIFICIAL (FLOTANTE) -->
  <button id="btnToggleChat" class="chat-fab" type="button" onclick="window.toggleChat(event)">
    <span class="fab-icon">💬</span> Chat Legal IA
  </button>

  <div id="chatWidget" class="chat-panel">
    <div class="chat-header">
      <div style="display:flex; align-items:center; gap:0.5rem;">
        <span>🤖</span> Asistente Legal SATJE (RAG IA)
      </div>
      <button class="chat-close-btn" type="button" onclick="window.toggleChat(event)">✖</button>
    </div>
    
    <div class="chat-body" id="chatMessages">
      <div class="chat-msg ai">
        👋 ¡Hola! Soy tu <strong>Asistente Legal de Inteligencia Judicial</strong>.<br/><br/>
        Tengo acceso a las actuaciones reales de esta causa (${escapeHtml(causa || 'General')}), sus 4 fechas registrales y la etapa procesal.<br/><br/>
        ¿En qué te puedo asesorar o qué escrito necesitas redactar?
      </div>
    </div>

    <div class="chat-chips">
      <button type="button" class="chat-chip" onclick="window.usarPromptChip('Redactar escrito de impulso procesal Art. 245 COGEP')">📝 Impulso Procesal</button>
      <button type="button" class="chat-chip" onclick="window.usarPromptChip('Analizar riesgo de embargo y fechas registrales')">⚖️ Riesgo Embargo</button>
      <button type="button" class="chat-chip" onclick="window.usarPromptChip('Generar resumen ejecutivo corto para cliente por WhatsApp')">📲 Resumen WhatsApp</button>
    </div>

    <div class="chat-footer">
      <form class="chat-input-form" onsubmit="window.enviarMensajeChat(event)">
        <input type="text" id="chatInputText" class="chat-input" placeholder="Pregunta sobre esta causa o pide redactar..." required />
        <button type="submit" class="chat-send-btn">Enviar</button>
      </form>
    </div>
  </div>

  <script>
    window.inicializarEventosFormularios = function() {
      var formIndiv = document.getElementById('formSearchIndividual');
      if (formIndiv) {
        formIndiv.addEventListener('submit', function(e) {
          e.preventDefault();
          var input = document.getElementById('inputSearchIndividual');
          if (input && input.value.trim()) {
            window.ejecutarConsultaClientSide("/?causa=" + encodeURIComponent(input.value.trim()), "🔍 Consultando causa individual: " + input.value.trim());
          }
        });
      }

      var formLote = document.getElementById('formSearchLote');
      if (formLote) {
        formLote.addEventListener('submit', function(e) {
          e.preventDefault();
          var input = document.getElementById('inputSearchLote');
          if (input && input.value.trim()) {
            var limpias = input.value.split(/[\\r\\n,;]+/).map(function(s){ return s.trim(); }).filter(Boolean).join(',');
            window.ejecutarConsultaClientSide("/?causas=" + encodeURIComponent(limpias), "📋 Procesando lote de causas en paralelo...");
          }
        });
      }

      document.querySelectorAll('.chip-link').forEach(function(link) {
        link.addEventListener('click', function(e) {
          e.preventDefault();
          var targetUrl = this.getAttribute('href');
          if (targetUrl) {
            window.ejecutarConsultaClientSide(targetUrl, "📥 Cargando expediente judicial...");
          }
        });
      });
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() {
        window.inicializarEventosFormularios();
        window.verificarSesionAuth();
      });
    } else {
      window.inicializarEventosFormularios();
      window.verificarSesionAuth();
    }

    function copiarResumenIA() {
      var text = document.getElementById('resumenIaText').innerText;
      navigator.clipboard.writeText(text).then(function() {
        alert('📋 ¡Resumen de IA copiado al portapapeles!');
      });
    }

    function exportarCSV() {
      var table = document.getElementById("batchTable");
      if (!table) return;
      var csv = [];
      for (var i = 0; i < table.rows.length; i++) {
        var row = [], cols = table.rows[i].querySelectorAll("td, th");
        for (var j = 0; j < cols.length - 1; j++) {
          row.push('"' + cols[j].innerText.replace(/"/g, '""') + '"');
        }
        csv.push(row.join(","));
      }
      var csvFile = new Blob([csv.join("\\n")], { type: "text/csv;charset=utf-8;" });
      var downloadLink = document.createElement("a");
      downloadLink.download = "Resumen_Batch_SATJE.csv";
      downloadLink.href = window.URL.createObjectURL(csvFile);
      downloadLink.style.display = "none";
      document.body.appendChild(downloadLink);
      downloadLink.click();
    }
  </script>
</body>
</html>`;
}
