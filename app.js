// ============================================================
// app.js — Lógica Completa del Dashboard de Finanzas Personales
// Manejo de Sesión JWT, Fetch Seguro, KPIs, ML, Chart.js y CRUDs
// ============================================================

// ─────────────────────────────────────────
// CONFIGURACIÓN DINÁMICA DE LA URL DE LA API
// ─────────────────────────────────────────
// Si vas a desplegar el backend en Render / Railway, define su URL pública aquí:
const PRODUCTION_API_URL = 'https://aplicacion-finanzas-1.onrender.com';
const LOCAL_API_URL = 'http://127.0.0.1:8000';

function resolverApiUrl() {
    const hostname = (typeof window !== 'undefined' && window.location) ? window.location.hostname : '';
    const protocol = (typeof window !== 'undefined' && window.location) ? window.location.protocol : '';

    const esEntornoLocal = (
        protocol === 'file:' ||
        !hostname ||
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0'
    );

    if (esEntornoLocal) {
        return LOCAL_API_URL;
    }

    if (PRODUCTION_API_URL && PRODUCTION_API_URL.trim() !== '' && !PRODUCTION_API_URL.includes('tu-backend')) {
        return PRODUCTION_API_URL.trim().replace(/\/$/, '');
    }

    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
        return window.location.origin;
    }

    return LOCAL_API_URL;
}

const API_URL = resolverApiUrl();
const BASE_URL = `${API_URL.replace(/\/$/, '')}/api`;
const API_BASE_URL = BASE_URL; // Alias de compatibilidad global

// ─────────────────────────────────────────
// GESTIÓN DE AUTENTICACIÓN Y TOKENS (JWT)
// ─────────────────────────────────────────

const AUTH = {
    getAccessToken: () => localStorage.getItem('fp_access_token'),
    getRefreshToken: () => localStorage.getItem('fp_refresh_token'),
    getUser: () => {
        try {
            return JSON.parse(localStorage.getItem('fp_user_data')) || null;
        } catch (_) {
            return null;
        }
    },
    setSession: (accessToken, refreshToken, user) => {
        if (accessToken) localStorage.setItem('fp_access_token', accessToken);
        if (refreshToken) localStorage.setItem('fp_refresh_token', refreshToken);
        if (user) localStorage.setItem('fp_user_data', JSON.stringify(user));
        actualizarInfoUsuarioUI();
    },
    clearSession: () => {
        localStorage.removeItem('fp_access_token');
        localStorage.removeItem('fp_refresh_token');
        localStorage.removeItem('fp_user_data');
        actualizarInfoUsuarioUI();
    },
    isAuthenticated: () => !!localStorage.getItem('fp_access_token'),
};

/** Actualiza el widget del usuario en el sidebar */
function actualizarInfoUsuarioUI() {
    const user = AUTH.getUser();
    const nameEl = document.getElementById('user-display-name');
    const emailEl = document.getElementById('user-display-email');
    if (user && nameEl && emailEl) {
        nameEl.textContent = user.nombre || 'Usuario';
        emailEl.textContent = user.correo || 'Conectado';
    } else if (nameEl && emailEl) {
        nameEl.textContent = 'Sin Sesión';
        emailEl.textContent = 'Inicia sesión para ver tus datos';
    }
}

/** Control de visibilidad del botón flotante (FAB) según sesión */
function actualizarVisibilidadFAB(autenticado) {
    const fab = document.getElementById('fab-quick-add');
    if (fab) {
        fab.style.display = autenticado ? 'inline-flex' : 'none';
    }
}

/** Control del Modal de Autenticación */
function mostrarModalAuth(tab = 'login') {
    const modal = document.getElementById('auth-modal');
    modal.style.display = 'flex';
    actualizarVisibilidadFAB(false);
    cambiarTabAuth(tab);
}

function ocultarModalAuth() {
    const modal = document.getElementById('auth-modal');
    modal.style.display = 'none';
    actualizarVisibilidadFAB(AUTH.isAuthenticated());
}

function cambiarTabAuth(tab) {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const formLogin = document.getElementById('form-login');
    const formRegister = document.getElementById('form-register');
    const titleEl = document.getElementById('auth-modal-title');
    const feedback = document.getElementById('auth-feedback');
    feedback.style.display = 'none';

    if (tab === 'login') {
        tabLogin.classList.add('active');
        tabRegister.classList.remove('active');
        formLogin.style.display = 'flex';
        formRegister.style.display = 'none';
        titleEl.textContent = 'Iniciar Sesión';
    } else {
        tabRegister.classList.add('active');
        tabLogin.classList.remove('active');
        formRegister.style.display = 'flex';
        formLogin.style.display = 'none';
        titleEl.textContent = 'Crear Cuenta';
    }
}

function autocompletarDemo() {
    const emailInput = document.getElementById('login-correo');
    const passInput = document.getElementById('login-password');
    const feedback = document.getElementById('auth-feedback');
    if (emailInput) emailInput.value = 'ana@example.com';
    if (passInput) passInput.value = 'Password123!';
    if (feedback) {
        feedback.style.display = 'none';
        feedback.textContent = '';
    }
}

function cerrarSesion() {
    if (confirm('¿Deseas cerrar tu sesión actual?')) {
        AUTH.clearSession();
        setEstadoAPI(false, 'Sesión finalizada');
        mostrarToast('Has cerrado sesión correctamente', 'info');
        mostrarModalAuth('login');
    }
}

// ─────────────────────────────────────────
// CLIENTE HTTP CON INTERCEPTOR DE TOKENS
// ─────────────────────────────────────────

let isRefreshing = false;

/**
 * Wrapper sobre fetch que inyecta el token Bearer JWT
 * y renueva automáticamente el token en caso de 401.
 */
async function apiFetch(endpoint, opciones = {}) {
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    const apiPath = cleanEndpoint.startsWith('/api') ? cleanEndpoint : `/api${cleanEndpoint}`;
    const url = endpoint.startsWith('http') ? endpoint : `${API_URL.replace(/\/$/, '')}${apiPath}`;
    const token = AUTH.getAccessToken();

    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        ...opciones.headers,
    };

    let response = await fetch(url, { ...opciones, headers });

    // Si el token expiró (401), intentar renovación con Refresh Token
    if (response.status === 401 && !opciones._retry && AUTH.getRefreshToken()) {
        if (!isRefreshing) {
            isRefreshing = true;
            try {
                const refreshResp = await fetch(`${API_URL.replace(/\/$/, '')}/api/auth/refresh`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refresh_token: AUTH.getRefreshToken() }),
                });

                if (refreshResp.ok) {
                    const data = await refreshResp.json();
                    AUTH.setSession(data.access_token, data.refresh_token, data.usuario);
                    isRefreshing = false;
                    // Reintentar petición original
                    opciones._retry = true;
                    opciones.headers = {
                        ...opciones.headers,
                        'Authorization': `Bearer ${data.access_token}`,
                    };
                    return apiFetch(endpoint, opciones);
                } else {
                    // Refresh token inválido o expirado
                    AUTH.clearSession();
                    mostrarModalAuth('login');
                }
            } catch (e) {
                AUTH.clearSession();
                mostrarModalAuth('login');
            } finally {
                isRefreshing = false;
            }
        }
    }

    if (response.status === 401) {
        AUTH.clearSession();
        mostrarModalAuth('login');
        throw new Error('Sesión expirada. Por favor ingresa nuevamente.');
    }

    if (!response.ok) {
        let detalle = `Error ${response.status}: ${response.statusText}`;
        try {
            const errBody = await response.json();
            detalle = errBody.detalle || errBody.detail || errBody.error || detalle;
            if (Array.isArray(detalle)) detalle = detalle.join(', ');
        } catch (_) { }
        throw new Error(detalle);
    }

    return response.json();
}

// ─────────────────────────────────────────
// ICONOS VECTORIALES INLINE (Lucide 1.5px)
// ─────────────────────────────────────────

const SVG_ICONS = {
    check: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    xCircle: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
    alertTriangle: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    info: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
    arrowDownLeft: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="17" y1="7" x2="7" y2="17"></line><polyline points="17 17 7 17 7 7"></polyline></svg>',
    arrowUpRight: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="7 7 17 7 17 17"></polyline></svg>',
    trash: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
    plus: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
    target: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="6"></circle><circle cx="12" cy="12" r="2"></circle></svg>',
    refresh: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"></path><path d="M8 16H3v5"></path></svg>',
    loader: '<svg class="icon-svg spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>',
    cpu: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"></rect><rect x="9" y="9" width="6" height="6"></rect><path d="M15 2v2"></path><path d="M15 20v2"></path><path d="M2 15h2"></path><path d="M2 9h2"></path><path d="M20 15h2"></path><path d="M20 9h2"></path><path d="M9 2v2"></path><path d="M9 20v2"></path></svg>',
};

// ─────────────────────────────────────────
// SEGURIDAD XSS (ESCAPADO HTML)
// ─────────────────────────────────────────

function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ─────────────────────────────────────────
// NOTIFICACIONES TOAST Y FEEDBACK
// ─────────────────────────────────────────

function mostrarToast(mensaje, tipo = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;
    const iconos = {
        success: SVG_ICONS.check,
        error: SVG_ICONS.xCircle,
        warning: SVG_ICONS.alertTriangle,
        info: SVG_ICONS.info,
    };
    toast.innerHTML = `<span class="toast-icon">${iconos[tipo] || SVG_ICONS.info}</span><span>${escapeHtml(mensaje)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(40px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

function setEstadoAPI(conectado, textoCustom) {
    const badge = document.getElementById('api-status');
    const texto = document.getElementById('status-text');
    if (badge && texto) {
        badge.className = `status-badge ${conectado ? 'connected' : 'error'}`;
        texto.textContent = textoCustom || (conectado ? 'Conectado' : 'Sin conexión');
    }
}

function mostrarErrorGlobal(mensaje) {
    const banner = document.getElementById('error-banner');
    const msg = document.getElementById('error-banner-msg');
    if (banner && msg) {
        msg.textContent = mensaje;
        banner.style.display = 'flex';
    }
}

// ─────────────────────────────────────────
// FORMATO DE MONEDA
// ─────────────────────────────────────────

function formatearPesos(valor) {
    const num = parseFloat(valor) || 0;
    return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(num);
}

/**
 * Formatea un valor numérico en miles estilo Colombia (es-CO, ej: 864000 -> 864.000)
 * eliminando cualquier carácter no numérico.
 */
function formatearMontoMilesCO(valor) {
    const soloDigitos = String(valor ?? '').replace(/\D/g, '');
    if (!soloDigitos) return '';
    const numero = Number(soloDigitos);
    if (!Number.isFinite(numero)) return '';
    return new Intl.NumberFormat('es-CO', {
        maximumFractionDigits: 0,
    }).format(numero);
}

/**
 * Convierte un texto formateado con puntos de miles (ej: "864.000") a Number puro (864000).
 */
function parsearMontoCOP(valor) {
    const limpio = String(valor ?? '').replace(/\./g, '').replace(/\D/g, '');
    if (!limpio) return NaN;
    return Number(limpio);
}

/**
 * Handler reutilizable para el evento `input` en campos monetarios COP.
 * Mantiene la posición relativa del cursor tras insertar puntos de miles.
 */
function manejarInputMontoCOP(event) {
    const input = event.target;
    if (!input) return;

    const valorOriginal = input.value;
    const cursorPos = input.selectionStart ?? valorOriginal.length;
    const digitosAntesCursor = valorOriginal.slice(0, cursorPos).replace(/\D/g, '').length;

    const valorFormateado = formatearMontoMilesCO(valorOriginal);
    input.value = valorFormateado;

    if (typeof input.setSelectionRange === 'function' && document.activeElement === input) {
        if (!valorFormateado) {
            input.setSelectionRange(0, 0);
            return;
        }
        let conteoDigitos = 0;
        let nuevaPos = valorFormateado.length;
        for (let i = 0; i < valorFormateado.length; i++) {
            if (/\d/.test(valorFormateado[i])) {
                conteoDigitos++;
            }
            if (conteoDigitos >= digitosAntesCursor) {
                nuevaPos = digitosAntesCursor === 0 ? 0 : i + 1;
                break;
            }
        }
        input.setSelectionRange(nuevaPos, nuevaPos);
    }
}

/** Vincula el formateo COP en tiempo real a todos los inputs monetarios */
function inicializarInputsMonto() {
    document.querySelectorAll('.input-monto').forEach((input) => {
        if (input.dataset.montoBound === 'true') return;
        input.addEventListener('input', manejarInputMontoCOP);
        if (input.value) {
            input.value = formatearMontoMilesCO(input.value);
        }
        input.dataset.montoBound = 'true';
    });
}

// ─────────────────────────────────────────
// NAVEGACIÓN SPA
// ─────────────────────────────────────────

function getSecciones() {
    return {
        'dashboard': document.getElementById('section-dashboard'),
        'movimientos': document.getElementById('section-movimientos'),
        'presupuestos-metas': document.getElementById('section-presupuestos-metas'),
        'analitica': document.getElementById('section-analitica'),
        'nuevo': document.getElementById('section-nuevo'),
    };
}

function toggleSidebar(abrir) {
    const sidebar = document.getElementById('sidebar') || document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!sidebar) return;

    const estaAbierto = sidebar.classList.contains('open');
    const forzar = typeof abrir === 'boolean' ? abrir : !estaAbierto;

    if (forzar) {
        sidebar.classList.add('open');
        if (overlay) overlay.classList.add('active');
        document.body.classList.add('no-scroll');
    } else {
        sidebar.classList.remove('open');
        if (overlay) overlay.classList.remove('active');
        document.body.classList.remove('no-scroll');
    }
}

function navegarA(id) {
    const sec = getSecciones();
    Object.values(sec).forEach(s => s && s.classList.remove('active'));
    if (sec[id]) sec[id].classList.add('active');

    // Actualizar enlaces del sidebar lateral
    const links = document.querySelectorAll('.nav-link');
    links.forEach(link => link.classList.remove('active'));
    const linkActivo = document.getElementById(`nav-${id}`);
    if (linkActivo) linkActivo.classList.add('active');

    // Actualizar items de la barra inferior móvil
    const bnavItems = document.querySelectorAll('.bnav-item');
    bnavItems.forEach(bitem => {
        bitem.classList.remove('active');
        if (bitem.getAttribute('data-target') === id) {
            bitem.classList.add('active');
        }
    });

    const titulos = {
        'dashboard': ['Dashboard', 'Resumen financiero en tiempo real'],
        'movimientos': ['Historial de Movimientos', 'Consulta, filtra y gestiona ingresos y gastos'],
        'presupuestos-metas': ['Metas y Presupuestos', 'Planificación mensual y seguimiento de ahorro'],
        'analitica': ['Analítica Predictiva', 'Modelos Machine Learning e Inteligencia Financiera'],
        'nuevo': ['Registrar Movimiento', 'Agrega un nuevo ingreso o gasto a tu cuenta'],
    };

    if (titulos[id]) {
        const titleEl = document.getElementById('page-title');
        const subTitleEl = document.getElementById('page-subtitle');
        if (titleEl) titleEl.textContent = titulos[id][0];
        if (subTitleEl) subTitleEl.textContent = titulos[id][1];
    }

    // Cerrar sidebar en móviles tras seleccionar una opción
    toggleSidebar(false);

    // Desplazar al inicio suavemente
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Carga perezosa de secciones
    if (id === 'movimientos') cargarTablaMovimientos();
    if (id === 'presupuestos-metas') {
        cargarPresupuestos();
        cargarMetas();
        cargarCategorias();
    }
    if (id === 'analitica') cargarDetalleAnalitica();
}

// Event listeners para navegación lateral
document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        const destino = link.id.replace('nav-', '');
        navegarA(destino);
    });
});

// Event listeners para barra inferior móvil
document.querySelectorAll('.bnav-item').forEach(bitem => {
    bitem.addEventListener('click', (e) => {
        e.preventDefault();
        const target = bitem.getAttribute('data-target');
        if (target) navegarA(target);
    });
});

// Botones de toggle para menú móvil
document.getElementById('btn-menu-toggle')?.addEventListener('click', () => toggleSidebar());
document.getElementById('btn-sidebar-close')?.addEventListener('click', () => toggleSidebar(false));
document.getElementById('sidebar-overlay')?.addEventListener('click', () => toggleSidebar(false));

// ─────────────────────────────────────────
// CARGA DE DATOS DEL DASHBOARD & KPIS
// ─────────────────────────────────────────

async function cargarResumen() {
    try {
        const data = await apiFetch('/resumen');
        const fIngresos = formatearPesos(data.total_ingresos);
        const fGastos = formatearPesos(data.total_gastos);
        const balance = data.balance;
        const fBalance = formatearPesos(balance);

        const elIngresos = document.getElementById('card-ingresos');
        const elGastos = document.getElementById('card-gastos');
        const elBalance = document.getElementById('card-balance');

        if (elIngresos) {
            elIngresos.textContent = fIngresos;
            elIngresos.title = fIngresos;
        }
        if (elGastos) {
            elGastos.textContent = fGastos;
            elGastos.title = fGastos;
        }
        if (elBalance) {
            elBalance.textContent = fBalance;
            elBalance.title = fBalance;
            elBalance.className = `kpi-value ${balance >= 0 ? 'text-income' : 'text-expense'}`;
        }

        const elAhorro = document.getElementById('card-tasa-ahorro');
        if (elAhorro) {
            elAhorro.textContent = data.porcentaje_ahorro > 0
                ? `Tasa de ahorro: ${data.porcentaje_ahorro}%`
                : 'Sin ahorro neto acumulado';
        }

        setEstadoAPI(true, 'Conectado');
    } catch (err) {
        document.getElementById('card-ingresos').textContent = '$ 0';
        document.getElementById('card-gastos').textContent = '$ 0';
        document.getElementById('card-balance').textContent = '$ 0';
        setEstadoAPI(false);
    }
}

async function cargarPrediccion() {
    try {
        const data = await apiFetch('/analitica/prediccion');
        const fPred = formatearPesos(data.prediccion);
        const elPred = document.getElementById('card-prediccion');
        if (elPred) {
            elPred.textContent = fPred;
            elPred.title = fPred;
        }

        const badges = {
            alta: '<span class="dot-indicator dot-high"></span> Alta confianza',
            media: '<span class="dot-indicator dot-medium"></span> Confianza media',
            baja: '<span class="dot-indicator dot-low"></span> Baja confianza',
        };
        const elConf = document.getElementById('prediccion-confianza');
        if (elConf) {
            elConf.innerHTML = badges[data.confianza] || escapeHtml(data.confianza);
        }
    } catch (err) {
        document.getElementById('card-prediccion').textContent = 'No disponible';
    }
}

async function cargarAnomalias() {
    try {
        const data = await apiFetch('/analitica/anomalias?umbral_z=1.5');
        const alertBox = document.getElementById('alerta-anomalias');
        const lista = document.getElementById('lista-anomalias');

        if (data.anomalias && data.anomalias.length > 0) {
            alertBox.style.display = 'block';
            lista.innerHTML = data.anomalias.map(a => `
                <li>
                    <strong>${escapeHtml(a.fecha)}</strong> — ${escapeHtml(a.nombre_categoria)}: 
                    <strong>${escapeHtml(formatearPesos(a.monto))}</strong> 
                    (Promedio: ${escapeHtml(formatearPesos(a.promedio_categoria))} · Z-Score: ${escapeHtml(a.z_score)})
                </li>
            `).join('');
        } else {
            alertBox.style.display = 'none';
        }
    } catch (err) {
        console.warn('Error al verificar anomalías:', err);
    }
}

let listaCategoriasCache = [];

async function cargarCategorias() {
    try {
        const data = await apiFetch('/categorias');
        listaCategoriasCache = data;

        // Llenar select en formulario de registro de movimiento y modal rápido
        filtrarCategoriasPorTipo();
        filtrarCategoriasRapidas();

        // Llenar select en filtro de movimientos
        const selectFiltro = document.getElementById('filtro-categoria');
        if (selectFiltro) {
            selectFiltro.innerHTML = '<option value="">Todas las categorías</option>' +
                data.map(c => `<option value="${escapeHtml(c.id_categoria)}">${escapeHtml(c.nombre)} (${escapeHtml(c.tipo)})</option>`).join('');
        }

        // Llenar select en formulario de presupuestos (solo gastos)
        const selectPresupuesto = document.getElementById('presupuesto-categoria');
        if (selectPresupuesto) {
            const soloGastos = data.filter(c => c.tipo === 'gasto');
            selectPresupuesto.innerHTML = soloGastos.map(c => `<option value="${escapeHtml(c.id_categoria)}">${escapeHtml(c.nombre)}</option>`).join('');
        }

        return data;
    } catch (err) {
        return [];
    }
}

function filtrarCategoriasPorTipo() {
    const tipoSelect = document.getElementById('tipo');
    const catSelect = document.getElementById('categoria');
    if (!tipoSelect || !catSelect) return;

    const tipoSeleccionado = tipoSelect.value;
    const filtradas = listaCategoriasCache.filter(c => c.tipo === tipoSeleccionado);

    catSelect.innerHTML = '<option value="">Seleccionar categoría...</option>' +
        filtradas.map(c => `<option value="${escapeHtml(c.id_categoria)}">${escapeHtml(c.nombre)}</option>`).join('');
}

function filtrarCategoriasRapidas() {
    const tipoSelect = document.getElementById('rapido-tipo');
    const catSelect = document.getElementById('rapido-categoria');
    if (!tipoSelect || !catSelect) return;

    const tipoSeleccionado = tipoSelect.value;
    const filtradas = listaCategoriasCache.filter(c => c.tipo === tipoSeleccionado);

    catSelect.innerHTML = '<option value="">Seleccionar categoría...</option>' +
        filtradas.map(c => `<option value="${escapeHtml(c.id_categoria)}">${escapeHtml(c.nombre)}</option>`).join('');
}

// ─────────────────────────────────────────
// TABLA DE MOVIMIENTOS Y PAGINACIÓN
// ─────────────────────────────────────────

let paginaActual = 1;
const limitePorPagina = 10;
let totalMovimientos = 0;
let movimientosVisiblesCache = [];

async function cargarTablaMovimientos() {
    const tbody = document.getElementById('tbody-movimientos');
    tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Cargando movimientos...</td></tr>`;

    const tipo = document.getElementById('filtro-tipo').value;
    const cat = document.getElementById('filtro-categoria').value;
    const desde = document.getElementById('filtro-desde').value;
    const hasta = document.getElementById('filtro-hasta').value;
    const montoMinRaw = document.getElementById('filtro-monto-min').value.replace(/\./g, '').trim();
    const montoMaxRaw = document.getElementById('filtro-monto-max').value.replace(/\./g, '').trim();
    const montoMin = montoMinRaw ? Number(montoMinRaw) : '';
    const montoMax = montoMaxRaw ? Number(montoMaxRaw) : '';

    const offset = (paginaActual - 1) * limitePorPagina;

    let endpoint = `/movimientos?paginado=true&limit=${limitePorPagina}&offset=${offset}`;
    if (tipo) endpoint += `&tipo=${encodeURIComponent(tipo)}`;
    if (cat) endpoint += `&id_categoria=${encodeURIComponent(cat)}`;
    if (desde) endpoint += `&desde=${encodeURIComponent(desde)}`;
    if (hasta) endpoint += `&hasta=${encodeURIComponent(hasta)}`;
    if (montoMin) endpoint += `&monto_min=${encodeURIComponent(montoMin)}`;
    if (montoMax) endpoint += `&monto_max=${encodeURIComponent(montoMax)}`;

    try {
        const data = await apiFetch(endpoint);
        const movimientos = data.items || [];
        movimientosVisiblesCache = movimientos;
        totalMovimientos = data.total || 0;

        actualizarPaginadorUI();

        if (movimientos.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-loading">No se encontraron movimientos con los filtros aplicados</td></tr>`;
            return;
        }

        tbody.innerHTML = movimientos.map(m => {
            const descHtml = m.descripcion
                ? escapeHtml(m.descripcion)
                : '<em style="color:var(--txt-muted)">Sin descripción</em>';
            const catHtml = escapeHtml(m.nombre_categoria || `Cat. #${m.id_categoria}`);
            const idMov = Number(m.id_movimiento);
            return `
                <tr>
                    <td>${escapeHtml(m.fecha)}</td>
                    <td>${descHtml}</td>
                    <td>${catHtml}</td>
                    <td>
                        <span class="badge ${m.tipo === 'ingreso' ? 'badge-income' : 'badge-expense'}">
                            ${m.tipo === 'ingreso' ? `${SVG_ICONS.arrowDownLeft} Ingreso` : `${SVG_ICONS.arrowUpRight} Gasto`}
                        </span>
                    </td>
                    <td class="${m.tipo === 'ingreso' ? 'text-income' : 'text-expense'}" style="font-weight:600">
                        ${escapeHtml(formatearPesos(m.monto))}
                    </td>
                    <td>
                        <button class="btn-action" onclick="eliminarMovimiento(${idMov})" title="Eliminar movimiento">
                            ${SVG_ICONS.trash} Eliminar
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        movimientosVisiblesCache = [];
        tbody.innerHTML = `<tr><td colspan="6" class="table-loading" style="color:var(--clr-expense)">Error al cargar: ${escapeHtml(err.message)}</td></tr>`;
    }
}

function escaparCeldaCSV(valor) {
    const str = valor === null || valor === undefined ? '' : String(valor);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function exportarMovimientosCSV() {
    if (!movimientosVisiblesCache || movimientosVisiblesCache.length === 0) {
        mostrarToast('No hay movimientos visibles para exportar', 'warning');
        return;
    }

    const encabezados = ['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Monto'];
    const filas = movimientosVisiblesCache.map(m => [
        escaparCeldaCSV(m.fecha || ''),
        escaparCeldaCSV(m.tipo === 'ingreso' ? 'Ingreso' : 'Gasto'),
        escaparCeldaCSV(m.nombre_categoria || `Cat. #${m.id_categoria}`),
        escaparCeldaCSV(m.descripcion || ''),
        escaparCeldaCSV(m.monto ?? 0),
    ].join(','));

    const contenidoCSV = [encabezados.join(','), ...filas].join('\r\n');
    const blob = new Blob(['\uFEFF' + contenidoCSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const hoy = new Date();
    const fechaArchivo = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;

    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `movimientos_finanzas_${fechaArchivo}.csv`;
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
    URL.revokeObjectURL(url);

    mostrarToast(`Se exportaron ${movimientosVisiblesCache.length} movimientos a CSV`, 'success');
}

document.getElementById('btn-exportar-csv')?.addEventListener('click', exportarMovimientosCSV);

function actualizarPaginadorUI() {
    const totalPaginas = Math.ceil(totalMovimientos / limitePorPagina) || 1;
    const btnPrev = document.getElementById('btn-prev-page');
    const btnNext = document.getElementById('btn-next-page');
    const info = document.getElementById('pagination-info');
    const currentNum = document.getElementById('current-page-display');

    if (btnPrev) btnPrev.disabled = paginaActual <= 1;
    if (btnNext) btnNext.disabled = paginaActual >= totalPaginas;

    if (info) {
        const start = totalMovimientos === 0 ? 0 : (paginaActual - 1) * limitePorPagina + 1;
        const end = Math.min(paginaActual * limitePorPagina, totalMovimientos);
        info.textContent = `Mostrando ${start}-${end} de ${totalMovimientos} movimientos`;
    }
    if (currentNum) currentNum.textContent = `Página ${paginaActual} de ${totalPaginas}`;
}

document.getElementById('btn-prev-page')?.addEventListener('click', () => {
    if (paginaActual > 1) {
        paginaActual--;
        cargarTablaMovimientos();
    }
});

document.getElementById('btn-next-page')?.addEventListener('click', () => {
    const totalPaginas = Math.ceil(totalMovimientos / limitePorPagina);
    if (paginaActual < totalPaginas) {
        paginaActual++;
        cargarTablaMovimientos();
    }
});

document.getElementById('btn-filtrar')?.addEventListener('click', () => {
    paginaActual = 1;
    cargarTablaMovimientos();
});

document.getElementById('btn-limpiar-filtros')?.addEventListener('click', () => {
    document.getElementById('filtro-tipo').value = '';
    document.getElementById('filtro-categoria').value = '';
    document.getElementById('filtro-desde').value = '';
    document.getElementById('filtro-hasta').value = '';
    document.getElementById('filtro-monto-min').value = '';
    document.getElementById('filtro-monto-max').value = '';
    paginaActual = 1;
    cargarTablaMovimientos();
});

async function eliminarMovimiento(id) {
    if (!confirm(`¿Estás seguro de eliminar el movimiento #${id}? Esta acción no se puede deshacer.`)) return;

    try {
        await apiFetch(`/movimientos/${id}`, { method: 'DELETE' });
        mostrarToast('Movimiento eliminado correctamente', 'success');
        await Promise.all([cargarTablaMovimientos(), cargarResumen(), inicializarGraficos()]);
    } catch (err) {
        mostrarToast(`Error al eliminar: ${err.message}`, 'error');
    }
}

// ─────────────────────────────────────────
// PRESUPUESTOS Y METAS DE AHORRO
// ─────────────────────────────────────────

function toggleFormPresupuesto() {
    const card = document.getElementById('card-form-presupuesto');
    card.style.display = card.style.display === 'none' ? 'block' : 'none';
}

function toggleFormMeta() {
    const card = document.getElementById('card-form-meta');
    card.style.display = card.style.display === 'none' ? 'block' : 'none';
}

async function cargarPresupuestos() {
    const contenedor = document.getElementById('lista-presupuestos');
    try {
        const data = await apiFetch('/presupuestos/resumen');
        if (!data.items || data.items.length === 0) {
            contenedor.innerHTML = `<div class="empty-state">No tienes presupuestos configurados para este mes.<br>¡Crea uno con el botón superior!</div>`;
            return;
        }

        contenedor.innerHTML = data.items.map(p => {
            const fillClass = p.sobregirado ? 'progress-fill-danger' : (p.porcentaje_usado > 80 ? 'progress-fill-warning' : 'progress-fill-income');
            const pct = Math.max(0, Number(p.porcentaje_usado) || 0);
            return `
                <div class="item-card">
                    <div class="item-card-header">
                        <span class="item-card-title">${escapeHtml(p.nombre_categoria)}</span>
                        <span class="badge ${p.sobregirado ? 'badge-warning' : 'badge-income'}">
                            ${p.sobregirado ? 'Sobregirado' : `${pct}% usado`}
                        </span>
                    </div>
                    <div class="progress-bar-container">
                        <div class="progress-bar-fill ${fillClass}" style="width: ${Math.min(100, pct)}%"></div>
                    </div>
                    <div class="item-card-footer">
                        <span>Gastado: <strong>${escapeHtml(formatearPesos(p.monto_gastado))}</strong></span>
                        <span>Límite: <strong>${escapeHtml(formatearPesos(p.monto_limite))}</strong></span>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        contenedor.innerHTML = `<div class="empty-state" style="color:var(--clr-expense)">Error al cargar presupuestos: ${escapeHtml(err.message)}</div>`;
    }
}

async function cargarMetas() {
    const contenedor = document.getElementById('lista-metas');
    try {
        const metas = await apiFetch('/metas');
        if (!metas || metas.length === 0) {
            contenedor.innerHTML = `<div class="empty-state">No tienes metas de ahorro activas.<br>Crea tu primera meta con el botón superior.</div>`;
            return;
        }

        contenedor.innerHTML = metas.map(m => {
            const pct = Math.max(0, Math.min(100, Number(m.porcentaje_progreso) || 0));
            return `
                <div class="item-card">
                    <div class="item-card-header">
                        <span class="item-card-title">${SVG_ICONS.target} ${escapeHtml(m.nombre)}</span>
                        <span class="badge ${m.completada ? 'badge-completed' : 'badge-income'}">
                            ${m.completada ? 'Completada' : `${pct}%`}
                        </span>
                    </div>
                    <div class="progress-bar-container">
                        <div class="progress-bar-fill progress-fill-primary" style="width: ${pct}%"></div>
                    </div>
                    <div class="item-card-footer">
                        <span>Ahorrado: <strong>${escapeHtml(formatearPesos(m.monto_actual))}</strong> de ${escapeHtml(formatearPesos(m.monto_objetivo))}</span>
                        ${!m.completada ? `
                            <button type="button" class="btn btn-ghost btn-sm btn-abonar-meta" data-meta-id="${Number(m.id_meta)}" data-meta-nombre="${escapeHtml(m.nombre)}">
                                ${SVG_ICONS.plus} Abonar
                            </button>
                        ` : `<span class="inline-status text-income">${SVG_ICONS.check} Meta lograda</span>`}
                    </div>
                </div>
            `;
        }).join('');

        contenedor.querySelectorAll('.btn-abonar-meta').forEach(btn => {
            btn.addEventListener('click', () => {
                abrirModalAbono(btn.dataset.metaId, btn.dataset.metaNombre);
            });
        });
    } catch (err) {
        contenedor.innerHTML = `<div class="empty-state" style="color:var(--clr-expense)">Error al cargar metas: ${escapeHtml(err.message)}</div>`;
    }
}

// Modal de Abono a Meta
function abrirModalAbono(idMeta, nombreMeta) {
    document.getElementById('abono-meta-id').value = idMeta;
    document.getElementById('abono-meta-nombre').textContent = `Destino: ${nombreMeta}`;
    document.getElementById('abono-monto').value = '';
    document.getElementById('modal-abono').style.display = 'flex';
}

function cerrarModalAbono() {
    document.getElementById('modal-abono').style.display = 'none';
}

document.getElementById('form-abono')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idMeta = document.getElementById('abono-meta-id').value;
    const monto = parsearMontoCOP(document.getElementById('abono-monto').value);

    if (!Number.isFinite(monto) || monto <= 0) {
        mostrarToast('Ingresa un monto válido para abonar', 'warning');
        return;
    }

    try {
        await apiFetch(`/metas/${idMeta}/abonar`, {
            method: 'POST',
            body: JSON.stringify({ monto }),
        });
        cerrarModalAbono();
        mostrarToast('Abono registrado con éxito', 'success');
        await cargarMetas();
    } catch (err) {
        mostrarToast(`Error al abonar: ${err.message}`, 'error');
    }
});

// Submit Formulario Presupuesto
document.getElementById('form-presupuesto')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id_categoria = parseInt(document.getElementById('presupuesto-categoria').value);
    const monto_limite = parsearMontoCOP(document.getElementById('presupuesto-monto').value);
    const hoy = new Date();

    if (!Number.isFinite(monto_limite) || monto_limite <= 0) {
        mostrarToast('Ingresa un monto límite válido mayor a cero', 'warning');
        return;
    }

    try {
        await apiFetch('/presupuestos', {
            method: 'POST',
            body: JSON.stringify({
                id_categoria,
                monto_limite,
                mes: hoy.getMonth() + 1,
                anio: hoy.getFullYear(),
            }),
        });
        mostrarToast('Presupuesto fijado correctamente', 'success');
        e.target.reset();
        toggleFormPresupuesto();
        await cargarPresupuestos();
    } catch (err) {
        mostrarToast(`Error: ${err.message}`, 'error');
    }
});

// Submit Formulario Meta
document.getElementById('form-meta')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nombre = document.getElementById('meta-nombre').value;
    const monto_objetivo = parsearMontoCOP(document.getElementById('meta-objetivo').value);
    const fecha_limite = document.getElementById('meta-fecha').value || null;

    if (!Number.isFinite(monto_objetivo) || monto_objetivo <= 0) {
        mostrarToast('Ingresa un monto objetivo válido mayor a cero', 'warning');
        return;
    }

    try {
        await apiFetch('/metas', {
            method: 'POST',
            body: JSON.stringify({
                nombre,
                monto_objetivo,
                fecha_limite,
            }),
        });
        mostrarToast('Meta de ahorro creada con éxito', 'success');
        e.target.reset();
        toggleFormMeta();
        await cargarMetas();
    } catch (err) {
        mostrarToast(`Error: ${err.message}`, 'error');
    }
});

// ─────────────────────────────────────────
// SECCIÓN ANALÍTICA & REENTRENAMIENTO ML
// ─────────────────────────────────────────

async function cargarDetalleAnalitica() {
    const elPrediccion = document.getElementById('ml-prediccion-detalle');
    const elAnomalias = document.getElementById('ml-anomalias-detalle');

    if (elPrediccion) elPrediccion.innerHTML = `<span class="skeleton-text">Calculando proyección...</span>`;
    if (elAnomalias) elAnomalias.innerHTML = `<span class="skeleton-text">Analizando patrones...</span>`;

    // Predicción
    try {
        const pred = await apiFetch('/analitica/prediccion');
        if (elPrediccion) {
            elPrediccion.innerHTML = `
                <p class="analytics-stat">${escapeHtml(formatearPesos(pred.prediccion))}</p>
                <p style="margin-top:8px;font-size:0.84rem;color:var(--txt-secondary)">
                    <strong>Nivel de Confianza:</strong> ${escapeHtml(String(pred.confianza || '').toUpperCase())} ${pred.modelo_cargado ? '(Modelo cargado desde joblib)' : ''}
                </p>
                <p style="margin-top:4px;font-size:0.8rem;color:var(--txt-muted)">${escapeHtml(pred.razon)}</p>
            `;
        }
    } catch (err) {
        if (elPrediccion) elPrediccion.innerHTML = `<p style="color:var(--clr-expense)">${escapeHtml(err.message)}</p>`;
    }

    // Anomalías
    try {
        const anom = await apiFetch('/analitica/anomalias?umbral_z=1.5');
        if (elAnomalias) {
            if (anom.total === 0) {
                elAnomalias.innerHTML = `<p class="inline-status" style="color:var(--clr-income)">${SVG_ICONS.check} No se detectaron gastos atípicos o anomalías en tu historial reciente.</p>`;
            } else {
                elAnomalias.innerHTML = `
                    <p class="inline-status" style="color:var(--clr-warning);margin-bottom:8px">
                        ${SVG_ICONS.alertTriangle} Se identificaron ${Number(anom.total) || 0} gasto(s) extraordinario(s):
                    </p>
                    ${anom.anomalias.map(a => `
                        <p style="font-size:0.8rem;color:var(--txt-secondary);margin-bottom:4px">
                            • <strong>${escapeHtml(a.fecha)}</strong> (${escapeHtml(a.nombre_categoria)}): ${escapeHtml(formatearPesos(a.monto))} (Z: ${escapeHtml(a.z_score)})
                        </p>
                    `).join('')}
                `;
            }
        }
    } catch (err) {
        if (elAnomalias) elAnomalias.innerHTML = `<p style="color:var(--clr-expense)">${escapeHtml(err.message)}</p>`;
    }
}

async function forzarReentrenamientoML() {
    const btn = document.getElementById('btn-reentrenar-ml');
    if (btn) {
        btn.innerHTML = `${SVG_ICONS.loader}<span>Entrenando Scikit-learn...</span>`;
        btn.disabled = true;
    }

    try {
        const res = await apiFetch('/analitica/entrenar', { method: 'POST' });
        mostrarToast(`Modelo reentrenado: ${res.mensaje}`, 'success');
        await Promise.all([cargarPrediccion(), cargarDetalleAnalitica()]);
    } catch (err) {
        mostrarToast(`Error al reentrenar: ${err.message}`, 'error');
    } finally {
        if (btn) {
            btn.innerHTML = `${SVG_ICONS.cpu}<span>Reentrenar Modelo (Joblib)</span>`;
            btn.disabled = false;
        }
    }
}

// ─────────────────────────────────────────
// GRÁFICOS (Chart.js)
// ─────────────────────────────────────────

if (typeof Chart !== 'undefined') {
    Chart.defaults.color = '#A1A1AA';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.06)';
    Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
}

const CHART_TOOLTIP_STYLE = {
    backgroundColor: '#141417',
    titleColor: '#FAFAFA',
    bodyColor: '#A1A1AA',
    borderColor: '#27272A',
    borderWidth: 1,
    padding: 10,
    cornerRadius: 6,
};

let chartDonut = null;
let chartLinea = null;

async function inicializarGraficos() {
    if (typeof Chart === 'undefined') {
        console.warn('Chart.js no está disponible.');
        return;
    }
    let movimientos = [];
    try {
        const data = await apiFetch('/movimientos?limit=200');
        movimientos = Array.isArray(data) ? data : (data.items || []);
    } catch (_) { }

    await renderizarGraficoDonut(movimientos);
    await renderizarGraficoLinea(movimientos);
}

async function renderizarGraficoDonut(movimientos) {
    if (typeof Chart === 'undefined') return;
    const canvas = document.getElementById('chartCategorias');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const gastos = movimientos.filter(m => m.tipo === 'gasto');
    const agrupado = {};
    gastos.forEach(m => {
        const cat = m.nombre_categoria || `Cat #${m.id_categoria}`;
        agrupado[cat] = (agrupado[cat] || 0) + parseFloat(m.monto);
    });

    const labels = Object.keys(agrupado);
    const valores = Object.values(agrupado);
    const colores = [
        '#E4E4E7',
        '#10B981',
        '#71717A',
        '#94A3B8',
        '#D97706',
        '#EF4444',
        '#52525B',
        '#059669',
        '#3F3F46',
    ];

    if (chartDonut) chartDonut.destroy();
    chartDonut = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['Sin datos de gastos'],
            datasets: [{
                data: valores.length ? valores : [1],
                backgroundColor: colores.slice(0, labels.length || 1),
                borderColor: '#111113',
                borderWidth: 2,
                hoverOffset: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '70%',
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        padding: 14,
                        boxWidth: 10,
                        boxHeight: 10,
                        usePointStyle: true,
                        pointStyle: 'circle',
                        color: '#A1A1AA',
                        font: { size: 11.5 },
                    },
                },
                tooltip: {
                    ...CHART_TOOLTIP_STYLE,
                    callbacks: {
                        label: (ctx) => ` ${new Intl.NumberFormat('es-CO').format(ctx.raw)} COP`,
                    },
                },
            },
        },
    });
}

async function renderizarGraficoLinea(movimientos) {
    if (typeof Chart === 'undefined') return;
    const canvas = document.getElementById('chartTendencia');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const meses = {};
    movimientos.forEach(m => {
        const mes = String(m.fecha).slice(0, 7);
        if (!meses[mes]) meses[mes] = { ingreso: 0, gasto: 0 };
        meses[mes][m.tipo] += parseFloat(m.monto);
    });

    const labels = Object.keys(meses).sort();
    const ingresos = labels.map(m => meses[m].ingreso);
    const gastos = labels.map(m => meses[m].gasto);

    const nombresLabels = labels.map(l => {
        const [yr, mo] = l.split('-');
        return new Date(parseInt(yr), parseInt(mo) - 1).toLocaleString('es-CO', { month: 'short', year: '2-digit' });
    });

    if (chartLinea) chartLinea.destroy();
    chartLinea = new Chart(ctx, {
        type: 'line',
        data: {
            labels: nombresLabels.length ? nombresLabels : ['Sin datos'],
            datasets: [
                {
                    label: 'Ingresos',
                    data: ingresos.length ? ingresos : [0],
                    borderColor: '#10B981',
                    backgroundColor: 'rgba(16, 185, 129, 0.06)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.32,
                    pointBackgroundColor: '#10B981',
                    pointBorderColor: '#111113',
                    pointBorderWidth: 1.5,
                    pointRadius: 3,
                    pointHoverRadius: 5,
                },
                {
                    label: 'Gastos',
                    data: gastos.length ? gastos : [0],
                    borderColor: '#EF4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.05)',
                    borderWidth: 2,
                    fill: true,
                    tension: 0.32,
                    pointBackgroundColor: '#EF4444',
                    pointBorderColor: '#111113',
                    pointBorderWidth: 1.5,
                    pointRadius: 3,
                    pointHoverRadius: 5,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'top',
                    align: 'end',
                    labels: {
                        padding: 14,
                        boxWidth: 8,
                        usePointStyle: true,
                        pointStyle: 'circle',
                        color: '#A1A1AA',
                        font: { size: 11.5 },
                    },
                },
                tooltip: {
                    ...CHART_TOOLTIP_STYLE,
                    callbacks: {
                        label: (ctx) => ` ${ctx.dataset.label}: ${new Intl.NumberFormat('es-CO').format(ctx.raw)} COP`,
                    },
                },
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255,255,255,0.06)' },
                    ticks: { color: '#71717A', font: { size: 11 } },
                },
                y: {
                    grid: { color: 'rgba(255,255,255,0.06)' },
                    ticks: {
                        color: '#71717A',
                        font: { size: 11 },
                        callback: (val) => new Intl.NumberFormat('es-CO', { notation: 'compact' }).format(val),
                    },
                },
            },
        },
    });
}

// ─────────────────────────────────────────
// FORMULARIO REGISTRAR MOVIMIENTO
// ─────────────────────────────────────────

document.getElementById('fecha').valueAsDate = new Date();

document.getElementById('form-movimiento')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const btnGuardar = document.getElementById('btn-guardar');
    const btnText = btnGuardar.querySelector('.btn-text');
    const btnLoader = btnGuardar.querySelector('.btn-loader');

    btnGuardar.disabled = true;
    btnText.style.display = 'none';
    btnLoader.style.display = 'inline-flex';

    const payload = {
        id_categoria: parseInt(document.getElementById('categoria').value),
        tipo: document.getElementById('tipo').value,
        monto: parsearMontoCOP(document.getElementById('monto').value),
        fecha: document.getElementById('fecha').value,
        descripcion: document.getElementById('descripcion').value || null,
    };

    if (!payload.id_categoria) {
        mostrarToast('Debes seleccionar una categoría válida', 'warning');
        btnGuardar.disabled = false;
        btnText.style.display = 'inline-flex';
        btnLoader.style.display = 'none';
        return;
    }

    if (!Number.isFinite(payload.monto) || payload.monto <= 0) {
        mostrarToast('Ingresa un monto válido mayor a cero', 'warning');
        btnGuardar.disabled = false;
        btnText.style.display = 'inline-flex';
        btnLoader.style.display = 'none';
        return;
    }

    try {
        await apiFetch('/movimientos', {
            method: 'POST',
            body: JSON.stringify(payload),
        });

        mostrarToast('Movimiento registrado correctamente', 'success');
        e.target.reset();
        document.getElementById('fecha').valueAsDate = new Date();
        filtrarCategoriasPorTipo();

        // Refrescar vistas
        await Promise.all([cargarResumen(), cargarAnomalias(), inicializarGraficos()]);
    } catch (err) {
        mostrarToast(`Error al guardar: ${err.message}`, 'error');
    } finally {
        btnGuardar.disabled = false;
        btnText.style.display = 'inline-flex';
        btnLoader.style.display = 'none';
    }
});

// ─────────────────────────────────────────
// FORMULARIOS DE AUTENTICACIÓN
// ─────────────────────────────────────────

document.getElementById('form-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const correo = document.getElementById('login-correo')?.value?.trim() || '';
    const contrasena = document.getElementById('login-password')?.value || '';
    const btn = document.getElementById('btn-submit-login');
    const btnText = btn?.querySelector('.btn-text');
    const btnLoader = btn?.querySelector('.btn-loader');
    const feedback = document.getElementById('auth-feedback');

    if (feedback) {
        feedback.style.display = 'none';
        feedback.textContent = '';
    }

    if (!correo || !contrasena) {
        if (feedback) {
            feedback.textContent = 'Por favor ingresa tu correo y contraseña';
            feedback.className = 'form-feedback error';
            feedback.style.display = 'block';
        }
        return;
    }

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = 'none';
    if (btnLoader) btnLoader.style.display = 'inline-flex';

    try {
        const response = await fetch(`${API_URL.replace(/\/$/, '')}/api/auth/login-json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo, contrasena }),
        });

        let res;
        try {
            res = await response.json();
        } catch (_) {
            res = {};
        }

        if (!response.ok) {
            throw new Error(res.detalle || res.detail || res.mensaje || 'Credenciales incorrectas o servidor no disponible');
        }

        AUTH.setSession(res.access_token, res.refresh_token, res.usuario);
        ocultarModalAuth();
        navegarA('dashboard');
        mostrarToast(`Bienvenido de nuevo, ${res.usuario?.nombre || 'Usuario'}`, 'success');

        // Cargar todo el dashboard
        await Promise.allSettled([
            cargarResumen(),
            cargarPrediccion(),
            cargarAnomalias(),
            cargarCategorias(),
            inicializarGraficos(),
        ]);
    } catch (err) {
        console.error('Error al iniciar sesión:', err);
        if (feedback) {
            feedback.textContent = err.message || 'Error de conexión con el backend';
            feedback.className = 'form-feedback error';
            feedback.style.display = 'block';
        }
        mostrarToast(err.message || 'Error de autenticación', 'error');
    } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.style.display = 'inline-flex';
        if (btnLoader) btnLoader.style.display = 'none';
    }
});

document.getElementById('form-register')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nombre = document.getElementById('reg-nombre')?.value?.trim() || '';
    const correo = document.getElementById('reg-correo')?.value?.trim() || '';
    const contrasena = document.getElementById('reg-password')?.value || '';
    const btn = document.getElementById('btn-submit-register');
    const btnText = btn?.querySelector('.btn-text');
    const btnLoader = btn?.querySelector('.btn-loader');
    const feedback = document.getElementById('auth-feedback');

    if (feedback) {
        feedback.style.display = 'none';
        feedback.textContent = '';
    }

    if (contrasena.length < 8) {
        mostrarToast('La contraseña debe tener mínimo 8 caracteres', 'warning');
        if (feedback) {
            feedback.textContent = 'La contraseña debe tener mínimo 8 caracteres';
            feedback.className = 'form-feedback warning';
            feedback.style.display = 'block';
        }
        return;
    }

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = 'none';
    if (btnLoader) btnLoader.style.display = 'inline-flex';

    try {
        const response = await fetch(`${API_URL.replace(/\/$/, '')}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nombre, correo, contrasena }),
        });

        let res;
        try {
            res = await response.json();
        } catch (_) {
            res = {};
        }

        if (!response.ok) {
            throw new Error(res.detalle || res.detail || res.mensaje || 'Error al registrar');
        }

        AUTH.setSession(res.access_token, res.refresh_token, res.usuario);
        ocultarModalAuth();
        navegarA('dashboard');
        mostrarToast(`Cuenta creada con éxito. Bienvenido, ${nombre}`, 'success');

        await Promise.allSettled([
            cargarResumen(),
            cargarPrediccion(),
            cargarAnomalias(),
            cargarCategorias(),
            inicializarGraficos(),
        ]);
    } catch (err) {
        console.error('Error en registro:', err);
        if (feedback) {
            feedback.textContent = err.message || 'Error al registrar';
            feedback.className = 'form-feedback error';
            feedback.style.display = 'block';
        }
        mostrarToast(err.message || 'Error al registrar', 'error');
    } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.style.display = 'inline-flex';
        if (btnLoader) btnLoader.style.display = 'none';
    }
});

// ─────────────────────────────────────────
// BOTÓN ACTUALIZAR
// ─────────────────────────────────────────

document.getElementById('btn-refresh')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-refresh');
    if (btn) {
        btn.innerHTML = `<span class="refresh-icon">${SVG_ICONS.loader}</span><span class="refresh-text">Actualizando...</span>`;
        btn.disabled = true;
    }

    await Promise.allSettled([
        cargarResumen(),
        cargarPrediccion(),
        cargarAnomalias(),
        inicializarGraficos(),
    ]);

    if (btn) {
        btn.innerHTML = `<span class="refresh-icon">${SVG_ICONS.refresh}</span><span class="refresh-text">Actualizar</span>`;
        btn.disabled = false;
    }
    mostrarToast('Datos actualizados en tiempo real', 'info');
});

// ─────────────────────────────────────────
// REGISTRO RÁPIDO (FAB)
// ─────────────────────────────────────────

async function abrirModalRapido() {
    const modal = document.getElementById('modal-registro-rapido');
    const form = document.getElementById('form-registro-rapido');
    if (!modal || !form) return;

    form.reset();
    if (listaCategoriasCache.length === 0) {
        await cargarCategorias();
    } else {
        filtrarCategoriasRapidas();
    }

    modal.style.display = 'flex';
    setTimeout(() => {
        document.getElementById('rapido-monto')?.focus();
    }, 40);
}

function cerrarModalRapido() {
    const modal = document.getElementById('modal-registro-rapido');
    if (modal) modal.style.display = 'none';
}

document.getElementById('modal-registro-rapido')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-registro-rapido') {
        cerrarModalRapido();
    }
});

document.getElementById('form-registro-rapido')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const btn = document.getElementById('btn-guardar-rapido');
    const btnText = btn?.querySelector('.btn-text');
    const btnLoader = btn?.querySelector('.btn-loader');

    const monto = parsearMontoCOP(document.getElementById('rapido-monto')?.value);
    const tipo = document.getElementById('rapido-tipo')?.value || 'gasto';
    const idCategoria = parseInt(document.getElementById('rapido-categoria')?.value, 10);
    const nota = document.getElementById('rapido-nota')?.value?.trim() || null;

    if (!Number.isFinite(monto) || monto <= 0) {
        mostrarToast('Ingresa un monto mayor a cero', 'warning');
        return;
    }

    if (!idCategoria) {
        mostrarToast('Selecciona una categoría válida', 'warning');
        return;
    }

    const hoy = new Date();
    const fechaLocal = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;

    if (btn) btn.disabled = true;
    if (btnText) btnText.style.display = 'none';
    if (btnLoader) btnLoader.style.display = 'inline-flex';

    try {
        await apiFetch('/movimientos', {
            method: 'POST',
            body: JSON.stringify({
                id_categoria: idCategoria,
                tipo,
                monto,
                fecha: fechaLocal,
                descripcion: nota,
            }),
        });

        cerrarModalRapido();
        mostrarToast('Movimiento registrado', 'success');

        const tareas = [
            cargarResumen(),
            cargarPrediccion(),
            cargarAnomalias(),
            inicializarGraficos(),
        ];
        if (document.getElementById('section-movimientos')?.classList.contains('active')) {
            tareas.push(cargarTablaMovimientos());
        }
        await Promise.allSettled(tareas);
    } catch (err) {
        mostrarToast(`Error al guardar: ${err.message}`, 'error');
    } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.style.display = 'inline-flex';
        if (btnLoader) btnLoader.style.display = 'none';
    }
});

// ─────────────────────────────────────────
// INICIALIZACIÓN & SERVICE WORKER (PWA)
// ─────────────────────────────────────────

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((err) => {
            console.warn('No se pudo registrar el Service Worker:', err);
        });
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    if (window.lucide) {
        window.lucide.createIcons();
    }

    inicializarInputsMonto();
    actualizarInfoUsuarioUI();

    if (!AUTH.isAuthenticated()) {
        mostrarModalAuth('login');
    } else {
        ocultarModalAuth();
        navegarA('dashboard');
        await Promise.allSettled([
            cargarResumen(),
            cargarPrediccion(),
            cargarAnomalias(),
            cargarCategorias(),
            inicializarGraficos(),
        ]);
    }
});