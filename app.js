/**
 * LAZO - Core Application Controller
 * Coordinates:
 * - Dynamic Tag Routing (?tag=TAG_ID) for Public Finders
 * - Owner Authentication & Multi-Pet Management (CRUD)
 * - Geolocation GPS Capture & WhatsApp/SMS Dispatch
 * - Web NFC Read & Write (NDEF URL)
 * - Dynamic QR Code Generation
 */

let currentScannedPet = null; // The pet being viewed by a finder
let activeAdminPet = null;    // The pet currently selected in owner dashboard
let ownerPetsList = [];       // List of all pets owned by logged-in user

// Preloader Manager
let preloaderHideTimer = null;

function showPreloader(message = "Cargando...") {
    if (preloaderHideTimer) {
        clearTimeout(preloaderHideTimer);
        preloaderHideTimer = null;
    }
    const preloader = document.getElementById('app-preloader');
    if (!preloader) return;
    const msgEl = document.getElementById('preloader-message') || preloader.querySelector('.preloader-tagline');
    if (msgEl) msgEl.textContent = message;
    preloader.classList.remove('preloader-hidden');
}

function dismissPreloader(delay = 0) {
    if (preloaderHideTimer) clearTimeout(preloaderHideTimer);
    if (delay > 0) {
        preloaderHideTimer = setTimeout(() => {
            const preloader = document.getElementById('app-preloader');
            if (preloader) preloader.classList.add('preloader-hidden');
        }, delay);
    } else {
        const preloader = document.getElementById('app-preloader');
        if (preloader) preloader.classList.add('preloader-hidden');
    }
}

function handleLogoClick(e) {
    if (window.pawDB && window.pawDB.currentUser) {
        if (e) e.preventDefault();
        showPreloader("Cargando...");
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        switchAdminTab('dashboard');
        setTimeout(() => dismissPreloader(), 250);
    }
}

// Safety timeout: Ensure preloader always dismisses even on slow or offline connections
setTimeout(dismissPreloader, 2500);

// Initialize on Load
document.addEventListener('DOMContentLoaded', async () => {
    initAuthListeners();
    try {
        await routeApp();
    } catch (err) {
        console.error("Routing error:", err);
    } finally {
        registerServiceWorker();
        // Give a smooth 400ms transition for a pleasant walking loop before fadeout
        setTimeout(dismissPreloader, 400);
    }
});

// PWA Service Worker
function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(err => {
            console.log('SW registration note:', err.message);
        });
    }
}

// Router: Decide what to render based on URL and Auth
async function routeApp() {
    const urlParams = new URLSearchParams(window.location.search);
    const hash = window.location.hash;

    // Check for tag in query string (?tag=...) or hash (#tag=...)
    let tagId = urlParams.get('tag') || urlParams.get('id');
    if (!tagId && hash.startsWith('#tag=')) {
        tagId = hash.replace('#tag=', '');
    }

    if (tagId) {
        // If owner is already logged in, preload their pets in the background so tabs work immediately
        if (window.pawDB.currentUser) {
            window.pawDB.getPetsByOwner().then(pets => {
                if (Array.isArray(pets) && pets.length > 0) {
                    ownerPetsList = pets;
                    activeAdminPet = pets.find(p => p.tagId === tagId) || pets[0];
                }
            }).catch(() => {});
        }
        // Mode 1: Public Finder View for this specific dog
        await loadFinderViewForTag(tagId);
    } else if (window.pawDB.currentUser) {
        // Mode 2: Logged-in Owner Dashboard
        await loadOwnerDashboard();
    } else {
        // Mode 3: Public Portal / Welcome Screen
        loadPortalView();
    }
}

// -------------------------------------------------------------
// 1. PUBLIC FINDER VIEW (When a lost dog's tag is tapped/scanned)
// -------------------------------------------------------------
async function loadFinderViewForTag(tagId) {
    showView('view-finder');
    updateHeaderBadge('finder', tagId);
    syncHeaderAuthUI();

    const loader = document.getElementById('finder-loading');
    const content = document.getElementById('finder-content');
    const notFound = document.getElementById('finder-not-found');

    loader.classList.remove('hidden');
    content.classList.add('hidden');
    notFound.classList.add('hidden');

    try {
        const pet = await window.pawDB.getPetByTag(tagId);
        loader.classList.add('hidden');

        if (!pet) {
            notFound.classList.remove('hidden');
            document.getElementById('not-found-tag-id').textContent = tagId;
            return;
        }

        // If tag is not yet activated/claimed, show the Claim View
        if (pet.status === 'unclaimed') {
            loadClaimViewForTag(tagId);
            return;
        }

        currentScannedPet = pet;
        renderFinderCard(pet);
        content.classList.remove('hidden');

        // Log this scan in the background
        window.pawDB.logScanEvent(tagId, {
            method: "Escaneo de Tag Público",
            location: "Acceso Web a Ficha de Mascota"
        });
    } catch (err) {
        loader.classList.add('hidden');
        notFound.classList.remove('hidden');
        document.getElementById('not-found-tag-id').textContent = tagId;
        console.error("Error al cargar mascota:", err);
    }
}

function renderFinderCard(pet) {
    document.getElementById('finder-photo').src = pet.photo || 'icons/icon-512.png';
    document.getElementById('finder-name').textContent = pet.name;
    document.getElementById('finder-breed-age').textContent = `${pet.breed || ''} • ${pet.age || ''} • ${pet.gender || ''}`;
    document.getElementById('finder-tag-pill').textContent = pet.tagId;
    document.getElementById('finder-owner-name').textContent = pet.ownerName || 'Dueño/a';
    document.getElementById('finder-city').textContent = pet.city || 'No especificada';
    document.getElementById('finder-medical').textContent = pet.medicalNotes || 'Sin datos médicos especiales.';
    document.getElementById('finder-vet-microchip').textContent = pet.vetMicrochip || 'No registrado';
    document.getElementById('finder-clinic').textContent = pet.vetClinic || 'No especificada';

    // Primary Phone Link
    const callBtn = document.getElementById('finder-call-btn');
    const cleanPhone = (pet.phone || '').replace(/[^0-9+]/g, '');
    callBtn.href = `tel:${cleanPhone}`;
    document.getElementById('finder-call-text').textContent = `Llamar a ${pet.ownerName || 'Dueño'} (${pet.phone || ''})`;

    // Secondary Phone Link
    const altBox = document.getElementById('finder-alt-phone-box');
    if (pet.phone2 && pet.phone2.trim() !== '') {
        altBox.classList.remove('hidden');
        document.getElementById('finder-alt-call-btn').href = `tel:${pet.phone2.replace(/[^0-9+]/g, '')}`;
        document.getElementById('finder-alt-call-text').textContent = `Teléfono Alternativo: ${pet.phone2}`;
    } else {
        altBox.classList.add('hidden');
    }

    // WhatsApp Direct Link
    const waPhone = (pet.whatsapp || cleanPhone).replace(/[^0-9]/g, '');
    const waText = encodeURIComponent(`¡Hola ${pet.ownerName || ''}! Acabo de escanear el collar de tu perro ${pet.name} (Tag: ${pet.tagId}). Te escribo para avisarte que lo tengo a salvo.`);
    document.getElementById('finder-whatsapp-btn').href = `https://wa.me/${waPhone}?text=${waText}`;

    // Lost Mode Emergency State
    const headerBanner = document.getElementById('finder-header-banner');
    const statusBadge = document.getElementById('finder-status-badge');
    const lostAlertBox = document.getElementById('finder-lost-alert-box');
    const rewardBox = document.getElementById('finder-reward-box');

    if (pet.isLost) {
        headerBanner.className = "bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 text-white p-6 text-center relative overflow-hidden shadow-xl";
        statusBadge.className = "inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-black bg-white text-rose-600 shadow-md animate-bounce";
        statusBadge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span>¡ESTOY PERDIDO! AYÚDAME</span>`;
        lostAlertBox.classList.remove('hidden');

        if (pet.reward && pet.reward.trim() !== '') {
            rewardBox.classList.remove('hidden');
            document.getElementById('finder-reward-text').textContent = pet.reward;
        } else {
            rewardBox.classList.add('hidden');
        }
    } else {
        headerBanner.className = "bg-lazo-gradient text-white p-6 text-center relative overflow-hidden shadow-xl";
        statusBadge.className = "inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500 text-white shadow-md";
        statusBadge.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>Mascota Segura</span>`;
        lostAlertBox.classList.add('hidden');
        rewardBox.classList.add('hidden');
    }
}

// Real GPS Sharing by Finder
function shareFinderLocation() {
    if (!currentScannedPet) return;
    const feedback = document.getElementById('finder-gps-feedback');
    feedback.classList.remove('hidden');
    feedback.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5 text-lazo-coral"></i> Obteniendo ubicación GPS precisa...`;

    if (!('geolocation' in navigator)) {
        feedback.innerHTML = `<div class="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">Tu navegador no soporta geolocalización.</div>`;
        return;
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const lat = pos.coords.latitude.toFixed(6);
            const lng = pos.coords.longitude.toFixed(6);
            const acc = Math.round(pos.coords.accuracy);
            const mapUrl = `https://www.google.com/maps?q=${lat},${lng}`;
            const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            window.pawDB.logScanEvent(currentScannedPet.tagId, {
                method: "GPS Compartido por Quien lo Encontró",
                location: `Lat: ${lat}, Lng: ${lng} (±${acc}m)`,
                coords: `${lat},${lng}`
            });

            const waPhone = (currentScannedPet.whatsapp || currentScannedPet.phone).replace(/[^0-9]/g, '');
            const waMsg = encodeURIComponent(`¡Hola! Tengo a tu perro ${currentScannedPet.name}. Mi ubicación GPS exacta en el mapa es: ${mapUrl}`);

            feedback.innerHTML = `
                <div class="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-xs space-y-2 mt-2">
                    <p class="font-bold flex items-center"><i class="fa-solid fa-circle-check text-emerald-600 text-sm mr-1.5"></i> ¡Coordenadas GPS obtenidas!</p>
                    <p class="text-[11px] font-mono text-slate-600">Lat: ${lat}, Lng: ${lng} (Precisión: ±${acc}m)</p>
                    <div class="pt-1 flex flex-col gap-2">
                        <a href="https://wa.me/${waPhone}?text=${waMsg}" target="_blank" class="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-center flex items-center justify-center space-x-1.5 shadow-sm">
                            <i class="fa-brands fa-whatsapp text-base"></i>
                            <span>Enviar Ubicación por WhatsApp al Dueño</span>
                        </a>
                        <a href="sms:${(currentScannedPet.phone || '').replace(/[^0-9+]/g, '')}?&body=${encodeURIComponent(`Encontré a ${currentScannedPet.name}. Mi ubicación GPS es: ${mapUrl}`)}" class="w-full py-2 px-3 bg-slate-700 hover:bg-slate-800 text-white rounded-xl font-semibold text-center flex items-center justify-center space-x-1.5">
                            <i class="fa-solid fa-comment-sms"></i>
                            <span>Enviar por SMS</span>
                        </a>
                    </div>
                </div>
            `;
            triggerToast("📍 Coordenadas GPS obtenidas con éxito", "success");
        },
        (err) => {
            let msg = "No se pudo obtener la ubicación.";
            if (err.code === err.PERMISSION_DENIED) {
                msg = "Permiso de ubicación denegado en tu navegador.";
            }
            feedback.innerHTML = `<div class="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">${msg}</div>`;
            triggerToast(msg, "error");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
}

// -------------------------------------------------------------
// 1B. CLAIM & ACTIVATION (When scanning an unclaimed collar tag)
// -------------------------------------------------------------
let currentClaimTagId = null;

function loadClaimViewForTag(tagId) {
    currentClaimTagId = tagId;
    showView('view-claim');
    updateHeaderBadge('claim', tagId);
    syncHeaderAuthUI();

    const tagPill = document.getElementById('claim-tag-pill');
    if (tagPill) tagPill.textContent = tagId;

    const pinInput = document.getElementById('claim-pin-input');
    if (pinInput) pinInput.value = '';

    const errBox = document.getElementById('claim-error-box');
    if (errBox) errBox.classList.add('hidden');

    checkClaimAuthStatus();
}

function checkClaimAuthStatus() {
    const user = window.pawDB.currentUser;
    const loggedInBox = document.getElementById('claim-auth-logged-in');
    const loggedOutBox = document.getElementById('claim-auth-logged-out');
    const emailEl = document.getElementById('claim-user-email');

    if (user && user.email) {
        if (loggedInBox) loggedInBox.classList.remove('hidden');
        if (loggedOutBox) loggedOutBox.classList.add('hidden');
        if (emailEl) emailEl.textContent = user.email;
    } else {
        if (loggedInBox) loggedInBox.classList.add('hidden');
        if (loggedOutBox) loggedOutBox.classList.remove('hidden');
    }
}

async function submitTagClaim() {
    if (!currentClaimTagId) return;

    const pinInput = document.getElementById('claim-pin-input');
    const pin = (pinInput ? pinInput.value : '').trim().toUpperCase();
    const errBox = document.getElementById('claim-error-box');
    const errText = document.getElementById('claim-error-text');
    const btn = document.getElementById('btn-submit-claim');

    const showError = (msg) => {
        if (errBox && errText) {
            errText.textContent = msg;
            errBox.classList.remove('hidden');
        }
        triggerToast(msg, "error");
    };

    if (!pin) {
        showError("Por favor ingresá el Código Secreto de Activación (PIN) de la caja.");
        if (pinInput) pinInput.focus();
        return;
    }

    // Step 1: Ensure user is authenticated
    let user = window.pawDB.currentUser;
    if (!user) {
        const nameInput = document.getElementById('claim-owner-name');
        const emailInput = document.getElementById('claim-owner-email');
        const passInput = document.getElementById('claim-owner-pass');

        const name = (nameInput ? nameInput.value : '').trim();
        const email = (emailInput ? emailInput.value : '').trim().toLowerCase();
        const pass = (passInput ? passInput.value : '');

        if (!email || !pass) {
            showError("Ingresá tu correo y contraseña para crear tu cuenta de dueño.");
            return;
        }
        if (pass.length < 4) {
            showError("La contraseña debe tener al menos 4 caracteres.");
            return;
        }

        try {
            if (btn) {
                btn.disabled = true;
                btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Creando cuenta...`;
            }
            user = await window.pawDB.signUp(email, pass, name || 'Dueño');
        } catch (authErr) {
            // If already registered, attempt login
            try {
                user = await window.pawDB.signIn(email, pass);
            } catch (loginErr) {
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = `<i class="fa-solid fa-shield-cat text-lg mr-2"></i> Activar Collar y Proteger a mi Mascota`;
                }
                showError(authErr.message || loginErr.message);
                return;
            }
        }
    }

    // Step 2: Validate Pet Fields
    const petNameInput = document.getElementById('claim-pet-name');
    const petPhoneInput = document.getElementById('claim-pet-phone');
    const petBreedInput = document.getElementById('claim-pet-breed');
    const petNotesInput = document.getElementById('claim-pet-notes');

    const petName = (petNameInput ? petNameInput.value : '').trim();
    const petPhone = (petPhoneInput ? petPhoneInput.value : '').trim();
    const petBreed = (petBreedInput ? petBreedInput.value : '').trim();
    const petNotes = (petNotesInput ? petNotesInput.value : '').trim();

    if (!petName) {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fa-solid fa-shield-cat text-lg mr-2"></i> Activar Collar y Proteger a mi Mascota`;
        }
        showError("Ingresá el nombre de tu mascota.");
        if (petNameInput) petNameInput.focus();
        return;
    }
    if (!petPhone) {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fa-solid fa-shield-cat text-lg mr-2"></i> Activar Collar y Proteger a mi Mascota`;
        }
        showError("Ingresá un teléfono de contacto ante emergencias.");
        if (petPhoneInput) petPhoneInput.focus();
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Activando collar...`;
    }

    showPreloader("Procesando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    try {
        const petPayload = {
            name: petName,
            breed: petBreed,
            phone: petPhone,
            whatsapp: petPhone,
            ownerName: user.name || 'Dueño',
            medicalNotes: petNotes,
            isLost: false,
            photo: 'icons/icon-512.png'
        };

        const claimedPet = await window.pawDB.claimTag(currentClaimTagId, pin, petPayload);
        dismissPreloader();
        triggerToast("🎉 ¡Collar activado exitosamente!", "success");

        // Redirect to live public card
        setTimeout(() => {
            window.location.href = `./?tag=${encodeURIComponent(currentClaimTagId)}`;
        }, 800);
    } catch (claimErr) {
        dismissPreloader();
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fa-solid fa-shield-cat text-lg mr-2"></i> Activar Collar y Proteger a mi Mascota`;
        }
        showError(claimErr.message);
    }
}

// -------------------------------------------------------------
// 2. OWNER ADMIN DASHBOARD (When logged in)
// -------------------------------------------------------------
async function loadOwnerDashboard() {
    showView('view-admin');
    updateHeaderBadge('owner');
    syncHeaderAuthUI();

    const user = window.pawDB.currentUser;
    document.getElementById('header-user-email').textContent = user.email || user.name || "Dueño";

    ownerPetsList = await window.pawDB.getPetsByOwner();

    const emptyBox = document.getElementById('owner-empty-state');
    const contentBox = document.getElementById('owner-pet-content');

    if (ownerPetsList.length === 0) {
        activeAdminPet = null;
        if (emptyBox) emptyBox.classList.remove('hidden');
        if (contentBox) contentBox.classList.add('hidden');
        renderPetSelector();
        return;
    }

    if (emptyBox) emptyBox.classList.add('hidden');
    if (contentBox) contentBox.classList.remove('hidden');

    if (!activeAdminPet || !ownerPetsList.find(p => p.tagId === activeAdminPet.tagId)) {
        activeAdminPet = ownerPetsList[0];
    }

    renderPetSelector();
    await switchAdminTab('dashboard');
}

function renderPetSelector() {
    const selector = document.getElementById('pet-selector-dropdown');
    selector.innerHTML = '';

    ownerPetsList.forEach(pet => {
        const option = document.createElement('option');
        option.value = pet.tagId;
        option.textContent = `${pet.name} (${pet.tagId})${pet.isLost ? ' 🚨 ¡PERDIDO!' : ''}`;
        if (activeAdminPet && pet.tagId === activeAdminPet.tagId) {
            option.selected = true;
        }
        selector.appendChild(option);
    });
}

async function onPetSelectChange(event) {
    showPreloader("Cargando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const selectedTag = event.target.value;
    activeAdminPet = ownerPetsList.find(p => p.tagId === selectedTag);
    await renderActivePetDashboard();
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    setTimeout(dismissPreloader, 250);
}

async function renderActivePetDashboard() {
    if (!activeAdminPet) return;
    const pet = activeAdminPet;

    // Header Hero
    document.getElementById('dash-pet-name').textContent = pet.name;
    document.getElementById('dash-pet-breed').textContent = `${pet.breed} • ${pet.age}`;
    document.getElementById('dash-pet-photo').src = pet.photo;
    document.getElementById('dash-pet-tag').textContent = pet.tagId;

    // Lost Mode Card & Button
    const banner = document.getElementById('admin-lost-banner');
    const badge = document.getElementById('dash-status-badge');
    const btnText = document.getElementById('admin-lost-btn-text');

    if (pet.isLost) {
        badge.textContent = "EXTRAVIADO";
        badge.className = "absolute -bottom-2 -right-2 px-2.5 py-0.5 rounded-full text-xs font-black uppercase tracking-wider bg-rose-600 text-white border-2 border-white shadow animate-pulse";
        banner.className = "bg-gradient-to-r from-rose-600 to-red-700 text-white rounded-3xl p-6 shadow-xl flex flex-col md:flex-row items-center justify-between transition gap-4";
        document.getElementById('admin-banner-title').textContent = "🚨 ¡Alerta de Extravío Activa!";
        document.getElementById('admin-banner-desc').textContent = `Quien escanee el collar de ${pet.name} verá de inmediato la alerta roja de emergencia y tus botones de llamada.`;
        btnText.textContent = "Marcar como a Salvo";
    } else {
        badge.textContent = "SEGURO";
        badge.className = "absolute -bottom-2 -right-2 px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500 text-white border-2 border-white shadow";
        banner.className = "bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-3xl p-6 shadow-xl flex flex-col md:flex-row items-center justify-between transition gap-4";
        document.getElementById('admin-banner-title').textContent = "Mascota Segura en Casa";
        document.getElementById('admin-banner-desc').textContent = `El tag de ${pet.name} está en modo pasivo. Quien lo toque verá la ficha informativa y tus contactos.`;
        btnText.textContent = "Activar Modo Extraviado";
    }

    // Public Link
    const publicUrl = getPetPublicUrl(pet.tagId);
    document.getElementById('admin-pet-public-url').value = publicUrl;

    // Populate Edit Form
    populateEditForm(pet);

    // Render NFC & QR tools for this specific pet
    renderNfcTools(pet);
    renderQrCode(pet);
    await renderScanLogs(pet.tagId);
}

function getPetPublicUrl(tagId) {
    const base = window.location.origin + window.location.pathname;
    return `${base}?tag=${encodeURIComponent(tagId)}`;
}

async function toggleActivePetLostMode() {
    if (!activeAdminPet) return;
    showPreloader("Procesando...");
    try {
        const newStatus = !activeAdminPet.isLost;
        await window.pawDB.setLostMode(activeAdminPet.tagId, newStatus);
        activeAdminPet.isLost = newStatus;

        // Update in ownerPetsList
        const idx = ownerPetsList.findIndex(p => p.tagId === activeAdminPet.tagId);
        if (idx !== -1) ownerPetsList[idx].isLost = newStatus;

        renderPetSelector();
        await renderActivePetDashboard();
        dismissPreloader();

        if (newStatus) {
            triggerToast(`🚨 ¡Modo Extraviado Activado para ${activeAdminPet.name}!`, "error");
        } else {
            triggerToast(`🎉 ¡${activeAdminPet.name} marcada como a salvo!`, "success");
        }
    } catch (err) {
        dismissPreloader();
        triggerToast("Error: " + err.message, "error");
    }
}

let currentVerifiedTag = null;

function openActivationModal() {
    if (!window.pawDB.currentUser) {
        openAuthModal();
        triggerToast("Iniciá sesión o creá tu cuenta para activar tu medalla", "info");
        return;
    }
    const modal = document.getElementById('modal-activation-code');
    if (!modal) return;
    
    resetActivationModal();
    modal.classList.remove('hidden');
    const input = document.getElementById('activation-hex-input');
    if (input) {
        input.value = '';
        setTimeout(() => input.focus(), 100);
    }
}

function closeActivationModal() {
    const modal = document.getElementById('modal-activation-code');
    if (modal) modal.classList.add('hidden');
}

function resetActivationModal() {
    const stepInput = document.getElementById('activation-step-input');
    const stepExisting = document.getElementById('activation-step-existing');
    const errorMsg = document.getElementById('activation-error-msg');
    const input = document.getElementById('activation-hex-input');

    if (stepInput) stepInput.classList.remove('hidden');
    if (stepExisting) stepExisting.classList.add('hidden');
    if (errorMsg) {
        errorMsg.classList.add('hidden');
        errorMsg.textContent = '';
    }
    if (input) {
        input.value = '';
        setTimeout(() => input.focus(), 100);
    }
    currentVerifiedTag = null;
}

async function submitActivationCode() {
    const input = document.getElementById('activation-hex-input');
    const errorMsg = document.getElementById('activation-error-msg');
    const submitBtn = document.getElementById('activation-submit-btn');

    if (!input) return;
    const code = input.value.trim().toUpperCase();
    if (!code) {
        if (errorMsg) {
            errorMsg.textContent = "Por favor ingresá el código hexadecimal de 6 caracteres.";
            errorMsg.classList.remove('hidden');
        }
        input.focus();
        return;
    }

    if (errorMsg) errorMsg.classList.add('hidden');
    showPreloader("Procesando...");
    const originalBtnText = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1"></i> <span>Verificando...</span>`;
    }

    try {
        const res = await window.pawDB.verifyActivationCode(code);
        currentVerifiedTag = res;
        dismissPreloader();

        if (res.status === 'claimed') {
            // Already registered! Note that pet info exists & offer re-write or edit
            const stepInput = document.getElementById('activation-step-input');
            const stepExisting = document.getElementById('activation-step-existing');
            if (stepInput) stepInput.classList.add('hidden');
            if (stepExisting) stepExisting.classList.remove('hidden');

            const pet = res.pet || {};
            const photoEl = document.getElementById('activation-existing-photo');
            const nameEl = document.getElementById('activation-existing-name');
            const tagEl = document.getElementById('activation-existing-tag');
            const ownerEl = document.getElementById('activation-existing-owner');

            if (photoEl) photoEl.src = pet.photo || 'icons/icon-512.png';
            if (nameEl) nameEl.textContent = pet.name || 'Mascota Registrada';
            if (tagEl) tagEl.textContent = `${res.tagId} (PIN: ${res.activationCode || code})`;
            if (ownerEl) ownerEl.textContent = pet.ownerName ? `Dueño: ${pet.ownerName}` : (pet.ownerEmail ? `Dueño: ${pet.ownerEmail}` : '');
        } else {
            // Unclaimed / Virgin tag!
            closeActivationModal();
            triggerToast("🎉 ¡Código verificado! Completá los datos de tu mascota.", "success");
            openAddNewPetFormWithTag(res.tagId, res.activationCode || code);
        }
    } catch (err) {
        dismissPreloader();
        if (errorMsg) {
            errorMsg.textContent = err.message || "Código incorrecto o no encontrado.";
            errorMsg.classList.remove('hidden');
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnText;
        }
    }
}

async function handleExistingTagRewrite() {
    if (!currentVerifiedTag) return;
    const pet = currentVerifiedTag.pet;
    const tagId = currentVerifiedTag.tagId;

    closeActivationModal();
    showPreloader("Cargando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    if (pet) {
        activeAdminPet = pet;
    } else {
        activeAdminPet = { tagId: tagId, name: 'Mi Mascota' };
    }

    await switchAdminTab('nfc');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    dismissPreloader();
    triggerToast(`Medalla lista para re-grabar: ${activeAdminPet.name}`, "info");

    setTimeout(() => {
        writeActivePetToNfc();
    }, 400);
}

async function handleExistingTagEdit() {
    if (!currentVerifiedTag) return;
    const pet = currentVerifiedTag.pet;

    closeActivationModal();
    showPreloader("Cargando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    if (pet) {
        activeAdminPet = pet;
        await switchAdminTab('profile');
        populateEditForm(pet);
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        dismissPreloader();
        triggerToast("Datos cargados. Podés editarlos y guardar.", "info");
    } else {
        dismissPreloader();
        openAddNewPetFormWithTag(currentVerifiedTag.tagId, currentVerifiedTag.activationCode);
    }
}

function openAddNewPetFormWithTag(tagId, activationCode) {
    activeAdminPet = null;
    const emptyBox = document.getElementById('owner-empty-state');
    const contentBox = document.getElementById('owner-pet-content');
    if (emptyBox) emptyBox.classList.add('hidden');
    if (contentBox) contentBox.classList.remove('hidden');

    const tagField = document.getElementById('form-pet-tag');
    if (tagField) {
        tagField.value = tagId;
        tagField.readOnly = true;
    }
    document.getElementById('form-pet-name').value = "";
    document.getElementById('form-pet-breed').value = "";
    document.getElementById('form-pet-age').value = "";
    document.getElementById('form-pet-gender').value = "Macho";
    document.getElementById('form-pet-photo-url').value = "";
    document.getElementById('form-pet-photo-preview').src = "icons/icon-512.png";
    document.getElementById('form-vet-chip').value = "";
    document.getElementById('form-pet-owner').value = window.pawDB.currentUser ? (window.pawDB.currentUser.name || "") : "";
    document.getElementById('form-pet-phone').value = "";
    document.getElementById('form-pet-phone2').value = "";
    document.getElementById('form-pet-whatsapp').value = "";
    document.getElementById('form-pet-city').value = "";
    document.getElementById('form-pet-clinic').value = "";
    document.getElementById('form-pet-medical').value = "";
    document.getElementById('form-pet-reward').value = "";

    const delBtn = document.getElementById('form-delete-pet-btn');
    if (delBtn) delBtn.classList.add('hidden');

    switchAdminTab('profile');
    document.getElementById('form-pet-name').focus();
    triggerToast(`Medalla ${tagId} vinculada. Completá los datos`, "success");
}

function openAddNewPetModal() {
    openActivationModal();
}

function populateEditForm(pet) {
    const tagField = document.getElementById('form-pet-tag');
    if (tagField) {
        tagField.value = pet.tagId;
        tagField.readOnly = true;
    }
    document.getElementById('form-pet-name').value = pet.name || "";
    document.getElementById('form-pet-breed').value = pet.breed || "";
    document.getElementById('form-pet-age').value = pet.age || "";
    document.getElementById('form-pet-gender').value = pet.gender || "Macho";
    document.getElementById('form-pet-photo-url').value = pet.photo || "";
    document.getElementById('form-pet-photo-preview').src = pet.photo || "";
    document.getElementById('form-vet-chip').value = pet.vetMicrochip || "";
    document.getElementById('form-pet-owner').value = pet.ownerName || "";
    document.getElementById('form-pet-phone').value = pet.phone || "";
    document.getElementById('form-pet-phone2').value = pet.phone2 || "";
    document.getElementById('form-pet-whatsapp').value = pet.whatsapp || "";
    document.getElementById('form-pet-city').value = pet.city || "";
    document.getElementById('form-pet-clinic').value = pet.vetClinic || "";
    document.getElementById('form-pet-medical').value = pet.medicalNotes || "";
    document.getElementById('form-pet-reward').value = pet.reward || "";

    const delBtn = document.getElementById('form-delete-pet-btn');
    if (delBtn) delBtn.classList.remove('hidden');
}

async function savePetProfile(event) {
    event.preventDefault();

    showPreloader("Procesando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    const tagId = document.getElementById('form-pet-tag').value.trim().toUpperCase();
    const isNewPetRegistration = !activeAdminPet || (activeAdminPet.tagId !== tagId);

    const petData = {
        tagId,
        name: document.getElementById('form-pet-name').value.trim(),
        breed: document.getElementById('form-pet-breed').value.trim(),
        age: document.getElementById('form-pet-age').value.trim(),
        gender: document.getElementById('form-pet-gender').value,
        photo: document.getElementById('form-pet-photo-url').value.trim() || 'icons/icon-512.png',
        vetMicrochip: document.getElementById('form-vet-chip').value.trim(),
        ownerName: document.getElementById('form-pet-owner').value.trim(),
        phone: document.getElementById('form-pet-phone').value.trim(),
        phone2: document.getElementById('form-pet-phone2').value.trim(),
        whatsapp: document.getElementById('form-pet-whatsapp').value.trim(),
        city: document.getElementById('form-pet-city').value.trim(),
        vetClinic: document.getElementById('form-pet-clinic').value.trim(),
        medicalNotes: document.getElementById('form-pet-medical').value.trim(),
        reward: document.getElementById('form-pet-reward').value.trim(),
        isLost: activeAdminPet ? activeAdminPet.isLost : false
    };

    try {
        const saved = await window.pawDB.savePet(petData);
        activeAdminPet = saved;
        ownerPetsList = await window.pawDB.getPetsByOwner();
        renderPetSelector();
        await renderActivePetDashboard();
        dismissPreloader();

        if (isNewPetRegistration) {
            triggerToast(`🎉 ¡${saved.name} guardado! Ahora apoyá tu medalla para grabarla`, "success");
            await switchAdminTab('nfc', true);
            setTimeout(() => {
                writeActivePetToNfc();
            }, 500);
        } else {
            await switchAdminTab('dashboard', true);
            triggerToast("¡Mascota guardada con éxito!", "success");
        }
    } catch (err) {
        dismissPreloader();
        triggerToast("Error al guardar: " + err.message, "error");
    }
}

async function deleteActivePet() {
    if (!activeAdminPet) return;
    const petName = activeAdminPet.name || 'esta mascota';
    const tagId = activeAdminPet.tagId;
    if (!confirm(`¿Estás seguro de que querés eliminar la ficha de ${petName} (${tagId})?\nEsta acción no se puede deshacer.`)) {
        return;
    }

    showPreloader("Procesando...");
    try {
        await window.pawDB.deletePet(tagId);
        dismissPreloader();
        triggerToast(`Ficha de ${petName} eliminada correctamente`, "success");
        await loadOwnerDashboard();
    } catch (err) {
        dismissPreloader();
        triggerToast("Error al eliminar: " + err.message, "error");
    }
}

// -------------------------------------------------------------
// 3. NFC & QR TOOLS
// -------------------------------------------------------------
async function renderNfcTools(pet) {
    const pill = document.getElementById('nfc-support-pill');
    if (!pill) return;

    if ('NDEFReader' in window) {
        pill.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800"><i class="fa-solid fa-circle-check mr-1.5"></i>Web NFC Compatible (Chrome Android)</span>`;
    } else {
        pill.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800"><i class="fa-solid fa-circle-info mr-1.5"></i>Web NFC no disponible en este navegador</span>`;
    }

    const publicUrl = getPetPublicUrl(pet.tagId);
    document.getElementById('nfc-target-url').value = publicUrl;

    // Load tag secret PIN for owner/manager view
    const pinDisplay = document.getElementById('nfc-tag-pin-display');
    if (pinDisplay) {
        pinDisplay.textContent = 'Cargando...';
        try {
            const tagInfo = await window.pawDB.getTagPin(pet.tagId);
            if (tagInfo && tagInfo.activationCode) {
                pinDisplay.textContent = tagInfo.activationCode;
            } else {
                pinDisplay.textContent = '------';
            }
        } catch (e) {
            pinDisplay.textContent = '------';
        }
    }
}

async function handleReformatActiveTag() {
    if (!activeAdminPet) return;
    const tagId = activeAdminPet.tagId;
    const petName = activeAdminPet.name;

    const confirmReset = confirm(
        `¿Querés reformatear la medalla ${tagId} de ${petName}?\n\n` +
        `• Se desvinculará a ${petName} de este collar.\n` +
        `• El tag volverá a estado 'VIRGEN / NO ACTIVADO'.\n` +
        `• Se generará un nuevo Código Secreto (PIN) para que puedas probar el flujo de activación desde cero con tu celular.`
    );

    if (!confirmReset) return;

    showPreloader("Procesando...");
    try {
        const res = await window.pawDB.resetTag(tagId);
        dismissPreloader();
        triggerToast("🎉 Medalla reformateada con éxito", "success");

        alert(
            `¡Medalla ${tagId} reformateada!\n\n` +
            `Nuevo Código Secreto (PIN): ${res.activationCode}\n\n` +
            `Ahora podés apoyar tu celular en el chip NFC (o abrir el link) para probar la pantalla de activación con este PIN.`
        );

        // Redirect directly to test the new activation claim screen
        window.location.href = `./?tag=${encodeURIComponent(tagId)}`;
    } catch (err) {
        dismissPreloader();
        triggerToast("Error: " + err.message, "error");
    }
}

async function handleCreateVirginTag() {
    showPreloader("Procesando...");
    try {
        const res = await window.pawDB.createVirginTag();
        dismissPreloader();
        triggerToast(`🎉 ¡Nueva medalla creada! Tag: ${res.tagId} | PIN: ${res.activationCode}`, "success");
        alert(
            `¡Nueva Medalla en Blanco Creada!\n\n` +
            `Tag ID: ${res.tagId}\n` +
            `Código Hexadecimal (PIN): ${res.activationCode}\n\n` +
            `Anotá o imprimí este código para colocarlo dentro del paquete o tarjeta de la medalla.`
        );
        if (activeAdminPet) {
            renderNfcTools(activeAdminPet);
        }
    } catch (err) {
        dismissPreloader();
        triggerToast("Error al crear medalla: " + err.message, "error");
    }
}

function copyTagPin() {
    const pinEl = document.getElementById('nfc-tag-pin-display');
    if (!pinEl) return;
    const pin = pinEl.textContent.trim();
    if (!pin || pin === 'Cargando...' || pin === '------') return;

    if (navigator.clipboard) {
        navigator.clipboard.writeText(pin).then(() => {
            triggerToast("¡PIN copiado al portapapeles!", "success");
        }).catch(() => {
            triggerToast("PIN: " + pin, "info");
        });
    } else {
        triggerToast("PIN: " + pin, "info");
    }
}

let nfcAbortController = null;
let nfcWaitingTimer = null;

function cancelNfcWrite() {
    if (nfcWaitingTimer) {
        clearTimeout(nfcWaitingTimer);
        nfcWaitingTimer = null;
    }
    if (nfcAbortController) {
        try { nfcAbortController.abort(); } catch(e){}
        nfcAbortController = null;
    }
    const statusBox = document.getElementById('nfc-writer-status');
    if (statusBox) statusBox.classList.add('hidden');
    triggerToast("Operación NFC cancelada", "info");
}

async function writeActivePetToNfc() {
    let currentPet = activeAdminPet;
    if (!currentPet && ownerPetsList && ownerPetsList.length > 0) {
        currentPet = ownerPetsList[0];
        activeAdminPet = currentPet;
    }
    if (!currentPet && currentScannedPet) {
        currentPet = currentScannedPet;
    }
    if (!currentPet) {
        triggerToast("Seleccioná o registrá una mascota primero", "info");
        return;
    }

    const statusBox = document.getElementById('nfc-writer-status');
    const targetUrl = getPetPublicUrl(currentPet.tagId);

    if (!('NDEFReader' in window)) {
        statusBox.classList.remove('hidden');
        statusBox.innerHTML = `
            <div class="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-900 text-xs space-y-2.5">
                <p class="font-bold flex items-center text-sm"><i class="fa-solid fa-circle-info mr-2 text-amber-600"></i> Web NFC no disponible en este dispositivo/navegador</p>
                <p class="text-slate-600 leading-relaxed">
                    Las computadoras (Mac/PC) y los navegadores de iPhone no permiten escribir directamente en chips NFC.
                </p>
                <p class="font-semibold text-slate-800">Para grabar tu medalla NTAG216:</p>
                <div class="p-2.5 bg-white rounded-xl border border-amber-200 font-mono text-[11px] flex items-center justify-between">
                    <span class="truncate mr-2">${targetUrl}</span>
                    <button onclick="copyText('nfc-target-url')" class="px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded font-sans font-bold text-[10px] shrink-0">Copiar</button>
                </div>
                <div class="pt-1">
                    <button onclick="openNfcTroubleshootModal()" class="w-full py-2 btn-lazo-primary text-white rounded-xl font-bold transition">
                        Ver Guía Paso a Paso para iPhone y Android
                    </button>
                </div>
            </div>
        `;
        return;
    }

    try {
        if (nfcAbortController) {
            try { nfcAbortController.abort(); } catch(e){}
        }
        nfcAbortController = new AbortController();
        if (nfcWaitingTimer) clearTimeout(nfcWaitingTimer);
        nfcWaitingTimer = setTimeout(() => {
            const tipBox = document.getElementById('nfc-waiting-tip');
            if (tipBox) {
                tipBox.innerHTML = `
                    <div class="p-3 bg-amber-50 border border-amber-200 rounded-xl text-left text-amber-900 text-xs space-y-2">
                        <p class="font-bold flex items-center text-xs">
                            <i class="fa-solid fa-circle-question mr-1.5 text-amber-600"></i> ¿Tu chip es nuevo de fábrica (en blanco)?
                        </p>
                        <p class="text-[11px] text-slate-600 leading-relaxed">
                            Los chips recién comprados vienen con memoria virgen sin formato NDEF. Los navegadores web no tienen permisos del sistema operativo para formatear chips vírgenes desde cero.
                        </p>
                        <p class="text-[11px] font-semibold text-slate-700">
                            <strong>Solución rápida (5 seg):</strong> Abrí la app gratuita <strong>NFC Tools</strong> en tu Android ➔ <em>Escribir ➔ Agregar registro ➔ URL</em> ➔ pegá el enlace de ${currentPet.name} y apoyá el chip. ¡Queda listo para siempre!
                        </p>
                    </div>
                `;
            }
        }, 6000);

        statusBox.classList.remove('hidden');
        statusBox.innerHTML = `
            <div class="p-4 bg-orange-50 border border-orange-200 rounded-2xl text-slate-800 text-xs text-center space-y-3">
                <i class="fa-solid fa-wifi text-3xl text-lazo-coral animate-pulse"></i>
                <div>
                    <p class="font-bold text-sm">Esperando medalla NFC...</p>
                    <p class="text-slate-600 mt-1">Apoyá la medalla firmemente contra la parte trasera de tu teléfono (junto a las cámaras o en el centro).</p>
                    <p class="text-[11px] text-slate-500 font-mono mt-0.5">${currentPet.name} (${currentPet.tagId})</p>
                </div>
                <div id="nfc-waiting-tip"></div>
                <div>
                    <button onclick="cancelNfcWrite()" class="px-4 py-1.5 bg-white hover:bg-slate-100 text-slate-600 rounded-xl font-semibold border border-slate-200 shadow-sm transition">
                        Cancelar
                    </button>
                </div>
            </div>
        `;

        const ndef = new NDEFReader();
        await ndef.write({
            records: [{ recordType: "url", data: targetUrl }]
        }, { signal: nfcAbortController.signal });

        if (nfcWaitingTimer) {
            clearTimeout(nfcWaitingTimer);
            nfcWaitingTimer = null;
        }

        statusBox.innerHTML = `
            <div class="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-xs text-center space-y-2.5">
                <i class="fa-solid fa-circle-check text-3xl text-emerald-600"></i>
                <p class="font-bold text-sm">¡Chip grabado exitosamente!</p>
                <p class="text-slate-600">Cualquier celular que toque este collar abrirá de inmediato la ficha de <strong>${currentPet.name}</strong> (${currentPet.tagId}).</p>
                <div class="pt-1.5 flex justify-center">
                    <button onclick="writeActivePetToNfc()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-sm transition flex items-center justify-center space-x-1.5">
                        <i class="fa-solid fa-microchip"></i>
                        <span>Grabar Otra Medalla con estos mismos datos</span>
                    </button>
                </div>
            </div>
        `;
        triggerToast("🎉 ¡Tag grabado con éxito!", "success");
    } catch (err) {
        if (nfcWaitingTimer) {
            clearTimeout(nfcWaitingTimer);
            nfcWaitingTimer = null;
        }
        if (err.name === 'AbortError') return;
        statusBox.innerHTML = `
            <div class="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs space-y-2">
                <p class="font-bold"><i class="fa-solid fa-triangle-exclamation mr-1.5"></i> No se pudo grabar el chip: ${err.message}</p>
                <p class="text-[11px] text-slate-600">Verificá que el NFC de tu teléfono esté encendido en Ajustes y que la funda del celular no sea metálica o magnética.</p>
                <button onclick="openNfcTroubleshootModal()" class="text-lazo-coral font-bold underline text-[11px]">
                    Ver soluciones frecuentes
                </button>
            </div>
        `;
        triggerToast("Error de NFC: " + err.message, "error");
    }
}

function renderQrCode(pet) {
    const container = document.getElementById('qrcode-canvas');
    if (!container) return;
    container.innerHTML = '';

    const publicUrl = getPetPublicUrl(pet.tagId);
    if (window.QRCode) {
        new QRCode(container, {
            text: publicUrl,
            width: 170,
            height: 170,
            colorDark: "#1e1b4b",
            colorLight: "#ffffff",
            correctLevel: QRCode.CorrectLevel.H
        });
    } else {
        container.innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=170x170&data=${encodeURIComponent(publicUrl)}" alt="QR" class="w-40 h-40 rounded-xl" />`;
    }
    document.getElementById('qr-share-url').value = publicUrl;
}

async function renderScanLogs(tagId) {
    const list = document.getElementById('scan-history-list');
    if (!list) return;
    list.innerHTML = '';

    try {
        const logs = await window.pawDB.getScanLogs(tagId);
        if (!Array.isArray(logs) || logs.length === 0) {
            list.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">No hay registros de escaneos aún.</p>`;
            return;
        }

        logs.forEach(log => {
            const div = document.createElement('div');
            div.className = "flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs";
            div.innerHTML = `
                <div class="flex items-center space-x-3">
                    <div class="w-8 h-8 rounded-full bg-orange-100 text-lazo-coral flex items-center justify-center shrink-0">
                        <i class="fa-solid fa-location-dot text-xs"></i>
                    </div>
                    <div>
                        <p class="font-bold text-slate-800">${escapeHtml(log.location || 'Escaneo')}</p>
                        <span class="text-[10px] text-slate-400">${escapeHtml(log.method || 'NFC')} • ${new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                </div>
                ${log.coords ? `<a href="https://maps.google.com/?q=${log.coords}" target="_blank" class="px-2.5 py-1 bg-orange-50 text-lazo-coral rounded-lg font-bold text-[10px]">Ver mapa</a>` : ''}
            `;
            list.appendChild(div);
        });
    } catch (e) {
        list.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">No hay registros de escaneos aún.</p>`;
    }
}

// -------------------------------------------------------------
// 4. PORTAL / LANDING VIEW (When opening site root without tag)
// -------------------------------------------------------------
function loadPortalView() {
    showView('view-portal');
    updateHeaderBadge('portal');
    syncHeaderAuthUI();
}

function searchTagFromPortal() {
    const input = document.getElementById('portal-tag-input');
    const tag = input.value.trim().toUpperCase();
    if (!tag) {
        triggerToast("Ingresá un código de tag", "error");
        return;
    }
    window.location.search = `?tag=${encodeURIComponent(tag)}`;
}

// -------------------------------------------------------------
// 5. AUTHENTICATION CONTROLLER
// -------------------------------------------------------------
function syncHeaderAuthUI() {
    const authBtn = document.getElementById('header-auth-btn');
    if (authBtn) {
        if (window.pawDB && window.pawDB.currentUser) {
            authBtn.classList.add('hidden');
        } else {
            authBtn.classList.remove('hidden');
            const text = document.getElementById('header-auth-btn-text');
            if (text) text.textContent = "Ingresar";
        }
    }

    // Admin link visibility: strictly only for superadmin (wesbk04@gmail.com)
    const adminLink = document.getElementById('admin-panel-link');
    if (adminLink) {
        const isAdmin = window.pawDB && window.pawDB.currentUser && window.pawDB.currentUser.email && window.pawDB.currentUser.email.toLowerCase() === 'wesbk04@gmail.com';
        adminLink.classList.toggle('hidden', !isAdmin);
    }
}

function initAuthListeners() {
    syncHeaderAuthUI();
    window.onAuthChanged = () => {
        syncHeaderAuthUI();
        if (typeof checkClaimAuthStatus === 'function') {
            checkClaimAuthStatus();
        }
    };

    // Photo input listener
    const photoFile = document.getElementById('form-pet-photo-file');
    const photoUrl = document.getElementById('form-pet-photo-url');
    const preview = document.getElementById('form-pet-photo-preview');

    if (photoFile) {
        photoFile.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const MAX_SIZE = 800;
                    let width = img.width;
                    let height = img.height;
                    if (width > height) {
                        if (width > MAX_SIZE) {
                            height = Math.round(height * (MAX_SIZE / width));
                            width = MAX_SIZE;
                        }
                    } else {
                        if (height > MAX_SIZE) {
                            width = Math.round(width * (MAX_SIZE / height));
                            height = MAX_SIZE;
                        }
                    }
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    const compressed = canvas.toDataURL('image/jpeg', 0.85);
                    photoUrl.value = compressed;
                    preview.src = compressed;
                };
                img.src = evt.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    if (photoUrl) {
        photoUrl.addEventListener('input', () => {
            if (photoUrl.value) preview.src = photoUrl.value;
        });
    }

    const hexInput = document.getElementById('activation-hex-input');
    if (hexInput) {
        hexInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submitActivationCode();
            }
        });
    }
}

function openAuthModal() {
    if (window.pawDB.currentUser) {
        // Already logged in, go to dashboard
        loadOwnerDashboard();
        return;
    }
    document.getElementById('auth-modal').classList.remove('hidden');
}

function closeAuthModal() {
    document.getElementById('auth-modal').classList.add('hidden');
}

function switchAuthTab(type) {
    const isLogin = type === 'login';
    document.getElementById('auth-tab-login').className = isLogin ? "flex-1 py-2 font-bold text-xs border-b-2 border-lazo-coral text-lazo-coral" : "flex-1 py-2 font-medium text-xs text-slate-400";
    document.getElementById('auth-tab-signup').className = !isLogin ? "flex-1 py-2 font-bold text-xs border-b-2 border-lazo-coral text-lazo-coral" : "flex-1 py-2 font-medium text-xs text-slate-400";
    document.getElementById('auth-signup-fields').classList.toggle('hidden', isLogin);
    document.getElementById('auth-submit-btn-text').textContent = isLogin ? "Ingresar a mi Cuenta" : "Crear mi Cuenta";
    document.getElementById('auth-form').dataset.mode = type;
}

async function handleAuthSubmit(event) {
    event.preventDefault();
    const mode = document.getElementById('auth-form').dataset.mode || 'login';
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value.trim() || 'Dueño';
    const submitBtn = document.getElementById('auth-submit-btn-text');

    const origText = submitBtn.textContent;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1"></i> Procesando...`;
    showPreloader("Procesando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    try {
        if (mode === 'signup') {
            await window.pawDB.signUp(email, password, name);
            triggerToast("¡Cuenta creada con éxito! Bienvenido/a", "success");
        } else {
            await window.pawDB.signIn(email, password);
            triggerToast("¡Sesión iniciada correctamente!", "success");
        }
        closeAuthModal();
        window.history.replaceState(null, '', window.location.pathname);
        await loadOwnerDashboard();
        dismissPreloader();
    } catch (err) {
        dismissPreloader();
        triggerToast(err.message, "error");
    } finally {
        submitBtn.textContent = origText;
    }
}

async function handleSignOut() {
    if (confirm("¿Cerrar sesión de dueño?")) {
        window.pawDB.signOut();
        syncHeaderAuthUI();
        triggerToast("Sesión cerrada", "success");
        window.location.search = "";
    }
}

// Bottom Nav Handler: Route or explain feature
async function handleBottomNavClick(tab) {
    showPreloader("Cargando...");
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    if (!window.pawDB.currentUser) {
        dismissPreloader();
        if (tab === 'dashboard') {
            showView('view-portal');
        } else {
            openFeatureInfoModal(tab);
        }
        return;
    }

    // Client is logged in! Switch to admin view
    showView('view-admin');

    // Ensure owner's pets are loaded into memory
    if (!ownerPetsList || ownerPetsList.length === 0) {
        try {
            ownerPetsList = await window.pawDB.getPetsByOwner();
        } catch (e) {
            ownerPetsList = [];
        }
    }

    // If owner genuinely has 0 pets registered:
    if (!ownerPetsList || ownerPetsList.length === 0) {
        dismissPreloader();
        if (tab === 'profile') {
            openAddNewPetModal();
        } else {
            triggerToast("Primero registrá los datos de tu mascota", "info");
            openAddNewPetModal();
        }
        return;
    }

    // Owner has at least 1 registered pet!
    if (!activeAdminPet || !ownerPetsList.find(p => p.tagId === activeAdminPet.tagId)) {
        if (currentScannedPet && ownerPetsList.find(p => p.tagId === currentScannedPet.tagId)) {
            activeAdminPet = ownerPetsList.find(p => p.tagId === currentScannedPet.tagId);
        } else {
            activeAdminPet = ownerPetsList[0];
        }
    }

    renderPetSelector();
    await switchAdminTab(tab);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    setTimeout(dismissPreloader, 250);
}

function openFeatureInfoModal(tab) {
    const modal = document.getElementById('feature-info-modal');
    const icon = document.getElementById('feature-info-icon');
    const title = document.getElementById('feature-info-title');
    const desc = document.getElementById('feature-info-desc');

    if (tab === 'profile') {
        icon.className = "w-16 h-16 rounded-3xl mx-auto flex items-center justify-center text-3xl shadow-sm bg-orange-50 text-lazo-coral";
        icon.innerHTML = `<i class="fa-solid fa-dog"></i>`;
        title.textContent = "Ficha Digital de Mascota";
        desc.textContent = "La ficha almacena el nombre, foto, teléfonos de contacto, WhatsApp directo, clínica veterinaria y notas médicas de tu perro. Cuando alguien escanee su medalla, verá estos datos al instante para ayudarte a recuperarlo.";
    } else if (tab === 'nfc') {
        icon.className = "w-16 h-16 rounded-3xl mx-auto flex items-center justify-center text-3xl shadow-sm bg-emerald-50 text-emerald-600";
        icon.innerHTML = `<i class="fa-solid fa-microchip"></i>`;
        title.textContent = "Programador de Medalla NFC";
        desc.textContent = "Te permite grabar tu medalla inteligente NTAG216 con el perfil de tu perro con un solo toque desde tu teléfono. Cualquier celular moderno podrá leer la medalla automáticamente sin apps.";
    } else if (tab === 'qr') {
        icon.className = "w-16 h-16 rounded-3xl mx-auto flex items-center justify-center text-3xl shadow-sm bg-purple-50 text-purple-600";
        icon.innerHTML = `<i class="fa-solid fa-qrcode"></i>`;
        title.textContent = "Código QR de Respaldo";
        desc.textContent = "Genera un código QR de alta resolución con el enlace directo a la ficha de tu mascota para imprimirlo en una tarjeta de respaldo o mandarlo a grabar en la placa del collar.";
    }

    modal.classList.remove('hidden');
}

function closeFeatureInfoModal() {
    document.getElementById('feature-info-modal').classList.add('hidden');
}

// -------------------------------------------------------------
// 6. MODALS & UI HELPERS
// -------------------------------------------------------------
function openNfcTroubleshootModal() {
    document.getElementById('nfc-help-modal').classList.remove('hidden');
}

function closeNfcTroubleshootModal() {
    document.getElementById('nfc-help-modal').classList.add('hidden');
}

function showView(viewId) {
    ['view-finder', 'view-admin', 'view-portal', 'view-claim'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', id !== viewId);
    });

    // Hide bottom navigation in activation (view-claim) and finder (view-finder)
    // so it doesn't distract or leak previous pet tabs
    const bottomNav = document.getElementById('bottom-nav');
    if (bottomNav) {
        const shouldShowNav = (viewId === 'view-admin' || viewId === 'view-portal');
        bottomNav.classList.toggle('hidden', !shouldShowNav);
    }
}

async function switchAdminTab(tabId, withPreloader = false) {
    if (withPreloader) {
        showPreloader("Cargando...");
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    showView('view-admin');

    const emptyBox = document.getElementById('owner-empty-state');
    const contentBox = document.getElementById('owner-pet-content');

    if ((!ownerPetsList || ownerPetsList.length === 0) && window.pawDB.currentUser) {
        try {
            ownerPetsList = await window.pawDB.getPetsByOwner();
        } catch (e) {
            ownerPetsList = [];
        }
    }

    if (!ownerPetsList || ownerPetsList.length === 0) {
        if (tabId === 'profile') {
            if (emptyBox) emptyBox.classList.add('hidden');
            if (contentBox) contentBox.classList.remove('hidden');
        } else {
            if (tabId === 'nfc' || tabId === 'qr') {
                triggerToast("Primero registrá los datos de tu mascota", "info");
                openAddNewPetModal();
                if (withPreloader) dismissPreloader();
                return;
            }
            if (emptyBox) emptyBox.classList.remove('hidden');
            if (contentBox) contentBox.classList.add('hidden');
            ['dashboard', 'profile', 'nfc', 'qr'].forEach(t => {
                const navBtn = document.getElementById(`nav-btn-${t}`);
                if (navBtn) {
                    navBtn.classList.toggle('text-lazo-coral', t === 'dashboard');
                    navBtn.classList.toggle('text-slate-400', t !== 'dashboard');
                }
            });
            if (withPreloader) dismissPreloader();
            return;
        }
    } else {
        if (emptyBox) emptyBox.classList.add('hidden');
        if (contentBox) contentBox.classList.remove('hidden');

        if (!activeAdminPet || !ownerPetsList.find(p => p.tagId === activeAdminPet.tagId)) {
            activeAdminPet = ownerPetsList[0];
        }

        // CRITICAL: Populate tab content when navigating to Ficha, NFC, QR or Dashboard
        if (tabId === 'profile' && activeAdminPet) {
            populateEditForm(activeAdminPet);
        } else if (tabId === 'nfc' && activeAdminPet) {
            await renderNfcTools(activeAdminPet);
        } else if (tabId === 'qr' && activeAdminPet) {
            renderQrCode(activeAdminPet);
        } else if (tabId === 'dashboard' && activeAdminPet) {
            await renderActivePetDashboard();
        }
    }

    ['dashboard', 'profile', 'nfc', 'qr'].forEach(t => {
        const tabEl = document.getElementById(`tab-${t}`);
        if (tabEl) {
            if (t === tabId) {
                tabEl.classList.remove('hidden');
            } else {
                tabEl.classList.add('hidden');
            }
        }
        const navBtn = document.getElementById(`nav-btn-${t}`);
        if (navBtn) {
            const isCurrent = (t === tabId);
            navBtn.classList.toggle('active-nav-btn', isCurrent);
            navBtn.classList.toggle('text-lazo-coral', isCurrent);
            navBtn.classList.toggle('text-slate-400', !isCurrent);
            const span = navBtn.querySelector('span');
            if (span) {
                span.classList.toggle('font-bold', isCurrent);
                span.classList.toggle('font-medium', !isCurrent);
            }
        }
    });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (withPreloader) {
        setTimeout(dismissPreloader, 250);
    }
}

function updateHeaderBadge(mode, tagId) {
    // Keep top bar clean and minimal (Logo + LAZO only)
    const badge = document.getElementById('header-badge');
    if (badge) badge.innerHTML = '';
}

function copyText(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    navigator.clipboard.writeText(input.value).then(() => {
        triggerToast("¡Enlace copiado al portapapeles!", "success");
    }).catch(() => {
        input.select();
        document.execCommand('copy');
        triggerToast("¡Copiado!", "success");
    });
}

function triggerToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    if (!toast) return;

    const icon = document.getElementById('toast-icon');
    const msg = document.getElementById('toast-message');

    toast.className = `fixed top-4 right-4 z-50 max-w-sm w-full p-4 rounded-2xl shadow-2xl border flex items-start space-x-3 transition-all duration-300 transform translate-y-0 ${
        type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'
    }`;

    icon.innerHTML = type === 'error' ? '<i class="fa-solid fa-triangle-exclamation text-rose-600 text-xl"></i>' : '<i class="fa-solid fa-circle-check text-emerald-600 text-xl"></i>';
    msg.textContent = message;

    toast.classList.remove('hidden');
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => {
        toast.classList.add('hidden');
    }, 4000);
}

function hideToast() {
    const toast = document.getElementById('toast');
    if (toast) toast.classList.add('hidden');
}

// -------------------------------------------------------------
// 7. BATCH & TAGS MANAGEMENT (Owner / Production Admin)
// -------------------------------------------------------------
let adminTagsData = [];

async function loadAdminTags(forceRefresh = false) {
    if (!adminTagsData.length || forceRefresh) {
        try {
            const res = await window.pawDB.adminGetAllTags();
            if (res && res.success && res.data) {
                adminTagsData = res.data.tags || [];
                // Update KPI stats
                const totalEl = document.getElementById('stat-total-tags');
                const unclaimedEl = document.getElementById('stat-unclaimed-tags');
                const claimedEl = document.getElementById('stat-claimed-tags');

                if (totalEl) totalEl.textContent = res.data.total ?? adminTagsData.length;
                if (unclaimedEl) unclaimedEl.textContent = res.data.unclaimedCount ?? 0;
                if (claimedEl) claimedEl.textContent = res.data.claimedCount ?? 0;
            }
        } catch (err) {
            console.error("Error loading admin tags:", err);
            triggerToast("Error al cargar lista de medallas", "error");
        }
    }
    filterAdminTags();
}

function filterAdminTags() {
    const searchInput = document.getElementById('tags-search-input');
    const filterSelect = document.getElementById('tags-filter-status');

    const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
    const statusFilter = filterSelect ? filterSelect.value : 'all';

    const filtered = adminTagsData.filter(item => {
        // Status filter
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;

        // Query filter
        if (!q) return true;
        const tagId = (item.tagId || '').toLowerCase();
        const pin = (item.activationCode || '').toLowerCase();
        const ownerEmail = (item.owner && item.owner.email ? item.owner.email : '').toLowerCase();
        const ownerName = (item.owner && item.owner.name ? item.owner.name : '').toLowerCase();
        const petName = (item.pet && item.pet.name ? item.pet.name : '').toLowerCase();
        const petBreed = (item.pet && item.pet.breed ? item.pet.breed : '').toLowerCase();

        return tagId.includes(q) || pin.includes(q) || ownerEmail.includes(q) || ownerName.includes(q) || petName.includes(q) || petBreed.includes(q);
    });

    renderAdminTags(filtered);
}

function renderAdminTags(list) {
    const tbody = document.getElementById('tags-table-body');
    const cards = document.getElementById('tags-cards-container');
    const emptyState = document.getElementById('tags-empty-state');

    if (!tbody || !cards) return;

    if (!list || list.length === 0) {
        tbody.innerHTML = '';
        cards.innerHTML = '';
        if (emptyState) emptyState.classList.remove('hidden');
        return;
    }

    if (emptyState) emptyState.classList.add('hidden');

    // Desktop Table Rows
    tbody.innerHTML = list.map(tag => {
        const isClaimed = tag.status === 'claimed';
        const statusBadge = isClaimed
            ? `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800"><i class="fa-solid fa-circle-check mr-1.5 text-[10px]"></i> Activado</span>`
            : `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800"><i class="fa-solid fa-box mr-1.5 text-[10px]"></i> En Caja</span>`;

        const ownerInfo = isClaimed && tag.owner
            ? `<div class="truncate max-w-[200px]"><p class="font-bold text-slate-800 truncate">${escapeHtml(tag.owner.name || 'Cliente')}</p><p class="text-[11px] text-slate-500 font-mono truncate">${escapeHtml(tag.owner.email)}</p></div>`
            : `<span class="text-slate-400 italic">Sin activar</span>`;

        const petInfo = isClaimed && tag.pet
            ? `<div class="flex items-center space-x-2"><div class="w-6 h-6 rounded-lg bg-orange-100 text-lazo-coral flex items-center justify-center text-xs font-bold shrink-0"><i class="fa-solid fa-paw text-[10px]"></i></div><div><span class="font-bold text-slate-800">${escapeHtml(tag.pet.name)}</span><span class="text-[10px] text-slate-400 block">${escapeHtml(tag.pet.breed || '')}</span></div></div>`
            : `<span class="text-slate-400 italic">—</span>`;

        return `
            <tr class="hover:bg-slate-50/80 transition">
                <td class="px-5 py-3 whitespace-nowrap">
                    <a href="./?tag=${encodeURIComponent(tag.tagId)}" target="_blank" class="font-mono font-bold text-lazo-coral hover:underline inline-flex items-center space-x-1">
                        <span>${escapeHtml(tag.tagId)}</span>
                        <i class="fa-solid fa-arrow-up-right-from-square text-[9px] opacity-70"></i>
                    </a>
                </td>
                <td class="px-5 py-3 whitespace-nowrap">
                    <button onclick="copyPinToClipboard('${tag.activationCode}')" title="Copiar PIN" class="group inline-flex items-center space-x-1.5 px-2.5 py-1 bg-slate-100 hover:bg-orange-100 rounded-lg text-slate-700 hover:text-lazo-coral font-mono font-bold transition">
                        <span>${escapeHtml(tag.activationCode)}</span>
                        <i class="fa-regular fa-copy text-[10px] text-slate-400 group-hover:text-lazo-coral"></i>
                    </button>
                </td>
                <td class="px-5 py-3 whitespace-nowrap">
                    ${statusBadge}
                </td>
                <td class="px-5 py-3">
                    ${ownerInfo}
                </td>
                <td class="px-5 py-3">
                    ${petInfo}
                </td>
                <td class="px-5 py-3 text-right whitespace-nowrap">
                    ${isClaimed ? `
                        <a href="./?tag=${encodeURIComponent(tag.tagId)}" target="_blank" class="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-slate-600 hover:text-lazo-coral text-[11px] font-bold transition inline-flex items-center space-x-1">
                            <i class="fa-solid fa-eye text-[10px]"></i>
                            <span>Ver Ficha</span>
                        </a>
                    ` : `
                        <a href="./?tag=${encodeURIComponent(tag.tagId)}" target="_blank" title="Abrir pantalla de activación de collar nuevo" class="px-2.5 py-1 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg text-amber-800 text-[11px] font-bold transition inline-flex items-center space-x-1">
                            <i class="fa-solid fa-wand-magic-sparkles text-[10px] text-amber-600"></i>
                            <span>Probar Activación</span>
                        </a>
                    `}
                </td>
            </tr>
        `;
    }).join('');

    // Mobile Cards View
    cards.innerHTML = list.map(tag => {
        const isClaimed = tag.status === 'claimed';
        return `
            <div class="p-3.5 space-y-2 bg-white rounded-2xl border border-slate-100 mb-2 shadow-xs">
                <div class="flex items-center justify-between">
                    <div class="flex items-center space-x-2">
                        <a href="./?tag=${encodeURIComponent(tag.tagId)}" target="_blank" class="font-mono font-black text-lazo-coral text-sm">
                            ${escapeHtml(tag.tagId)}
                        </a>
                        <button onclick="copyPinToClipboard('${tag.activationCode}')" class="px-2 py-0.5 bg-slate-100 hover:bg-orange-100 rounded-md font-mono text-xs font-bold text-slate-700 hover:text-lazo-coral flex items-center space-x-1">
                            <span>PIN: ${escapeHtml(tag.activationCode)}</span>
                            <i class="fa-regular fa-copy text-[9px] text-slate-400"></i>
                        </button>
                    </div>
                    ${isClaimed
                        ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">Activado</span>`
                        : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">En Caja</span>`
                    }
                </div>
                ${isClaimed ? `
                    <div class="text-xs bg-slate-50 p-2.5 rounded-xl space-y-1">
                        <p class="font-bold text-slate-800"><i class="fa-solid fa-paw text-lazo-coral mr-1 text-[11px]"></i> Mascota: ${escapeHtml(tag.pet?.name || '—')} <span class="text-slate-400 font-normal">(${escapeHtml(tag.pet?.breed || '')})</span></p>
                        <p class="text-slate-600 truncate"><i class="fa-regular fa-envelope text-slate-400 mr-1 text-[11px]"></i> ${escapeHtml(tag.owner?.email || '—')}</p>
                    </div>
                ` : `
                    <p class="text-[11px] text-slate-400 italic">Medalla lista para empaque físico y venta.</p>
                `}
            </div>
        `;
    }).join('');
}

function copyPinToClipboard(pin) {
    if (!pin) return;
    navigator.clipboard.writeText(pin).then(() => {
        triggerToast(`PIN copiado: ${pin}`, "success");
    }).catch(() => {
        triggerToast(`PIN: ${pin}`, "info");
    });
}

function copyTagsPinsList() {
    if (!adminTagsData.length) {
        triggerToast("No hay medallas cargadas", "error");
        return;
    }
    const lines = adminTagsData.map((t, idx) => `${idx + 1}. ${t.tagId} -> PIN: ${t.activationCode} (${t.status === 'claimed' ? 'Activado: ' + (t.owner?.email || '') : 'Disponible en caja'})`);
    const text = "LISTADO DE MEDALLAS Y PINS LAZO\n" + lines.join("\n");
    navigator.clipboard.writeText(text).then(() => {
        triggerToast("¡Listado completo copiado al portapapeles!", "success");
    }).catch(() => {
        triggerToast("Error al copiar al portapapeles", "error");
    });
}

function exportTagsCsv() {
    if (!adminTagsData.length) {
        triggerToast("No hay medallas para exportar", "error");
        return;
    }
    const headers = ["Numero", "Tag_ID", "PIN_Activacion", "URL_NFC_QR", "Estado", "Cliente_Email", "Cliente_Nombre", "Mascota_Nombre", "Fecha_Activacion"];
    const rows = adminTagsData.map((t, idx) => [
        idx + 1,
        `"${t.tagId}"`,
        `"${t.activationCode}"`,
        `"${t.url || ('https://lazo.krealo.online/?tag=' + t.tagId)}"`,
        `"${t.status}"`,
        `"${(t.owner && t.owner.email) || ''}"`,
        `"${(t.owner && t.owner.name) || ''}"`,
        `"${(t.pet && t.pet.name) || ''}"`,
        `"${t.claimedAt || ''}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `lazo_medallas_lote_50_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast("Descargando archivo CSV...", "success");
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, function (m) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m];
    });
}
