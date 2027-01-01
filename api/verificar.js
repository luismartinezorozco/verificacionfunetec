// Consulta pública de certificados por número de documento.
// Es la única vía pública a los datos: Firestore queda cerrado por reglas.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const MAX_CONSULTAS = 20;
const VENTANA_MS = 60_000;
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const CAMPOS_CONFIG = [
    'sign1Name', 'sign1Role', 'sign1Size', 'sign1X', 'sign1Y', 'sign1Image',
    'sign2Name', 'sign2Role', 'sign2Size', 'sign2X', 'sign2Y', 'sign2Image',
    'email', 'address', 'phone', 'website', 'watermarkMode', 'watermarkOpacity',
    'qrImage', 'qrSize', 'qrX', 'qrY'
];
const CAMPOS_CERTIFICADO = [
    'id', 'idType', 'name', 'course', 'hours', 'day', 'month', 'year',
    'validityType', 'validityYears', 'expYear', 'isIndefinite', ...CAMPOS_CONFIG
];

const elegir = (datos, campos) =>
    Object.fromEntries(campos.filter(c => datos[c] !== undefined).map(c => [c, datos[c]]));

function base(variable, nombre) {
    const existente = getApps().find(a => a.name === nombre);
    if (existente) return getFirestore(existente);
    if (!process.env[variable]) return null;
    return getFirestore(initializeApp({ credential: cert(JSON.parse(process.env[variable])) }, nombre));
}

// Freno básico por IP. Vive en la memoria de cada instancia, así que es un
// complemento de la regla de límite del firewall de Vercel, no un reemplazo.
const consultas = new Map();
function excedeLimite(ip) {
    const ahora = Date.now();
    if (consultas.size > 5000) {
        for (const [k, v] of consultas) if (ahora - v.inicio > VENTANA_MS) consultas.delete(k);
    }
    const actual = consultas.get(ip);
    if (!actual || ahora - actual.inicio > VENTANA_MS) {
        consultas.set(ip, { inicio: ahora, total: 1 });
        return false;
    }
    actual.total += 1;
    return actual.total > MAX_CONSULTAS;
}

// Devuelve { day, month, year } en hora de Colombia, o null si no hay fecha válida.
function partesDeFecha(valor) {
    if (!valor) return null;
    const soloFecha = typeof valor === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim());
    if (soloFecha) {
        const mes = MESES[Number(soloFecha[2]) - 1];
        return mes ? { day: String(Number(soloFecha[3])), month: mes, year: soloFecha[1] } : null;
    }
    const fecha = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
    if (Number.isNaN(fecha.getTime())) return null;
    const local = new Date(fecha.getTime() - 5 * 3600_000); // Colombia: UTC-5 todo el año
    return { day: String(local.getUTCDate()), month: MESES[local.getUTCMonth()], year: String(local.getUTCFullYear()) };
}

async function buscarNueva(db, documento) {
    const snap = await db.collection('certificados').where('id', '==', documento).get();
    return snap.docs.map(d => ({ ...elegir(d.data(), CAMPOS_CERTIFICADO), _source: 'NUEVO' }));
}

async function buscarAntigua(db, documento) {
    const datos = db.collection('artifacts').doc('funetec-lms').collection('public').doc('data');
    const usuarios = await datos.collection('users').where('document', '==', documento).limit(1).get();
    if (usuarios.empty) return [];

    const usuario = usuarios.docs[0].data();
    const certificados = await datos.collection('certificates')
        .where('studentId', '==', usuario.id || usuarios.docs[0].id).get();
    const aprobados = certificados.docs.map(d => d.data()).filter(c => c.status === 'approved' && c.courseId);

    const resultados = await Promise.all(aprobados.map(async certificado => {
        const cursoSnap = await datos.collection('courses').doc(String(certificado.courseId)).get();
        if (!cursoSnap.exists) return null;
        const curso = cursoSnap.data();
        const isIndefinite = curso.isIndefinite === true || certificado.isIndefinite === true
            || curso.validityType === 'no caduca' || curso.validityType === 'ocultar';
        const fecha = partesDeFecha(certificado.issueDate || certificado.createdAt || certificado.date);
        const validityYears = parseInt(curso.validityYears || certificado.validityYears || 2, 10) || 2;
        return {
            id: documento,
            idType: usuario.documentType || usuario.idType || 'CC',
            name: usuario.name || usuario.displayName || 'Estudiante',
            course: curso.name || curso.title || 'Curso sin nombre',
            hours: curso.hours || curso.duration || '0',
            ...(fecha || { sinFecha: true }),
            validityType: isIndefinite ? (curso.validityType === 'ocultar' ? 'ocultar' : 'no caduca') : 'aplica',
            validityYears: String(validityYears),
            isIndefinite,
            expYear: isIndefinite ? 9999 : (fecha ? Number(fecha.year) + validityYears : null),
            _source: 'ANTIGUO'
        };
    }));
    return resultados.filter(Boolean);
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Método no permitido.' });
    }

    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconocida';
    if (excedeLimite(ip)) {
        return res.status(429).json({ error: 'Demasiadas consultas. Espera un minuto e intenta de nuevo.' });
    }

    let documento;
    try { documento = req.body?.documento; } catch { /* JSON inválido */ }
    documento = typeof documento === 'string' ? documento.trim() : '';
    if (!/^[\p{L}\p{N}][\p{L}\p{N} .-]{2,29}$/u.test(documento)) {
        return res.status(400).json({ error: 'Número de documento no válido.' });
    }

    try {
        const nueva = base('FIREBASE_SERVICE_ACCOUNT', 'nueva');
        if (!nueva) throw new Error('Falta la variable FIREBASE_SERVICE_ACCOUNT');

        // Un fallo en la base antigua no debe tumbar la consulta, pero sí avisarse.
        let consultaParcial = false;
        const antigua = (async () => {
            const db = base('FIREBASE_SERVICE_ACCOUNT_LEGACY', 'antigua');
            if (!db) throw new Error('Falta la variable FIREBASE_SERVICE_ACCOUNT_LEGACY');
            return buscarAntigua(db, documento);
        })().catch(error => {
            console.error('Base antigua:', error.message);
            consultaParcial = true;
            return [];
        });

        const [nuevos, antiguos] = await Promise.all([buscarNueva(nueva, documento), antigua]);
        const certificados = [...nuevos, ...antiguos];

        // Las firmas solo viajan cuando hay un certificado que las necesita.
        let config = null;
        if (certificados.length > 0) {
            const snap = await nueva.collection('configuracion').doc('firmas').get();
            if (snap.exists) config = elegir(snap.data(), CAMPOS_CONFIG);
        }
        return res.status(200).json({ certificados, config, consultaParcial });
    } catch (error) {
        console.error('Error en la consulta:', error.message);
        return res.status(500).json({ error: 'No se pudo completar la consulta. Intenta más tarde.' });
    }
}
