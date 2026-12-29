// ---------- 1. CONFIGURACIÓN ----------
// Pega aquí la URL de Apps Script, la que termina en /exec
const URL_API = "https://script.google.com/macros/s/AKfycbxLq0f54viWikcpbefTqY8TI8QVrgdaVk_DikyaGJEdyOlJ_iNnEhDjWuNkXsqWwC93sQ/exec";

// Atajo para buscar un elemento de la pantalla por su id
const $ = function (id) { return document.getElementById(id); };

let sesion = null;        // quién inició sesión
let fotoLista = null;     // foto reducida, lista para enviar
let listaPaquetes = [];   // lo que ve el administrador


// ---------- 2. HABLAR CON APPS SCRIPT ----------
async function llamarApi(accion, datos) {
  if (!URL_API.startsWith("http")) {
    throw new Error("Falta pegar la URL de Apps Script en script.js");
  }

  const envio = Object.assign({ accion: accion, token: sesion ? sesion.token : "" }, datos);
  let respuesta;

  try {
    // text/plain evita el bloqueo del navegador entre GitHub y Google
    const peticion = await fetch(URL_API, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(envio)
    });
    respuesta = await peticion.json();
  } catch (error) {
    throw new Error("No hay conexión con Apps Script. Revisa la URL y la implementación.");
  }

  if (!respuesta.ok) {
    if (respuesta.error === "Sesión vencida") cerrarSesion();
    throw new Error(respuesta.error);
  }
  return respuesta;
}


// ---------- 3. CAMBIAR DE PANTALLA Y MOSTRAR AVISOS ----------
function mostrar(pantalla) {
  ["acceso", "registro", "listo", "paquetes"].forEach(function (id) {
    $(id).hidden = id !== pantalla;
  });
  $("barra").hidden = pantalla === "acceso";

  // El menú solo lo usa la recepcionista
  $("menu").hidden = !sesion || sesion.rol !== "recepcionista";
  $("irRegistrar").setAttribute("aria-current", pantalla === "paquetes" ? "false" : "page");
  $("irPendientes").setAttribute("aria-current", pantalla === "paquetes" ? "page" : "false");
  scrollTo(0, 0);
}

function avisar(texto) {
  $("aviso").textContent = texto || "";
  $("aviso").hidden = !texto;
  if (texto) scrollTo(0, 0);
}

// Bloquea el botón mientras se trabaja, para no enviar dos veces
async function trabajar(boton, textoEspera, tarea) {
  const textoOriginal = boton.textContent;
  boton.disabled = true;
  boton.textContent = textoEspera;
  avisar("");
  try {
    await tarea();
  } catch (error) {
    avisar(error.message);
  }
  boton.disabled = false;
  boton.textContent = textoOriginal;
}


// ---------- 4. INICIAR Y CERRAR SESIÓN ----------
$("formAcceso").onsubmit = function (evento) {
  evento.preventDefault();
  trabajar(evento.submitter || this.querySelector("button"), "Entrando...", async function () {
    sesion = await llamarApi("entrar", {
      usuario: $("usuario").value,
      clave: $("clave").value
    });
    $("clave").value = "";
    $("quien").textContent = sesion.nombre + " · " + sesion.recepcion;

    // Cada rol ve una pantalla distinta
    const esJefe = sesion.rol === "administrador";
    $("tituloLista").textContent = esJefe ? "Paquetes recibidos" : "Por entregar";
    $("thAccion").textContent = esJefe ? "Foto" : "Entrega";
    $("thEstado").hidden = $("filtroEstado").hidden = $("filtroRecepcion").hidden = !esJefe;
    $("buscar").value = $("filtroEstado").value = $("filtroRecepcion").value = "";

    if (esJefe) {
      mostrar("paquetes");
      await cargarPaquetes();
    } else {
      mostrar("registro");
      $("empresa").focus();
    }
  });
};

$("salir").onclick = function () {
  llamarApi("salir").catch(function () {});
  cerrarSesion();
  avisar("");
};

function cerrarSesion() {
  sesion = null;
  listaPaquetes = [];
  $("filas").innerHTML = "";
  if ($("ventanaFoto").open) $("ventanaFoto").close();
  limpiarFormulario();
  mostrar("acceso");
}


// ---------- 5. LA FOTO ----------
$("foto").onchange = async function () {
  const archivo = this.files[0];
  if (!archivo) return;
  avisar("");
  try {
    const imagen = await reducirFoto(archivo);
    fotoLista = imagen.split(",")[1];        // solo el contenido, sin el encabezado
    $("vistaPrevia").src = imagen;
    $("vistaPrevia").hidden = false;
    $("textoFoto").textContent = "Tocar para cambiar la foto";
  } catch (error) {
    avisar("No se pudo leer la foto. Intenta con otra.");
  }
};

// Una foto de celular pesa mucho: la achicamos a 1200 píxeles antes de enviarla
function reducirFoto(archivo) {
  return new Promise(function (terminar, fallar) {
    const imagen = new Image();
    imagen.onload = function () {
      const escala = Math.min(1, 1200 / Math.max(imagen.width, imagen.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      lienzo.getContext("2d").drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      URL.revokeObjectURL(imagen.src);
      terminar(lienzo.toDataURL("image/jpeg", 0.8));
    };
    imagen.onerror = fallar;
    imagen.src = URL.createObjectURL(archivo);
  });
}


// ---------- 6. REGISTRAR UN PAQUETE ----------
$("formPaquete").onsubmit = function (evento) {
  evento.preventDefault();
  if (!fotoLista) {
    avisar("Falta la foto del paquete.");
    return;
  }

  trabajar(evento.submitter || this.querySelector("button"), "Guardando...", async function () {
    const para = $("para").value.trim();
    const respuesta = await llamarApi("registrar", {
      empresa: $("empresa").value,
      mensajero: $("mensajero").value,
      identidad: $("identidad").value,
      para: para,
      foto: fotoLista
    });
    $("codigo").textContent = respuesta.id;
    $("detalle").textContent = "Para: " + para;
    limpiarFormulario();
    mostrar("listo");
  });
};

function irARegistrar() {
  avisar("");
  mostrar("registro");
  $("empresa").focus();
}
$("otro").onclick = irARegistrar;
$("irRegistrar").onclick = irARegistrar;

$("irPendientes").onclick = function () {
  trabajar(this, "Abriendo...", async function () {
    await cargarPaquetes();
    mostrar("paquetes");
  });
};

function limpiarFormulario() {
  $("formPaquete").reset();
  fotoLista = null;
  $("vistaPrevia").hidden = true;
  $("vistaPrevia").removeAttribute("src");
  $("textoFoto").textContent = "📷 Tomar foto del paquete";
}


// ---------- 7. LISTA DE PAQUETES ----------
async function cargarPaquetes() {
  const respuesta = await llamarApi("listar");
  listaPaquetes = respuesta.paquetes;

  const deHoy = listaPaquetes.filter(function (p) { return p.fecha.startsWith(respuesta.hoy); }).length;
  $("resumen").textContent = sesion.rol === "administrador"
    ? "Hoy: " + deHoy + " · En total: " + respuesta.total
    : "Pendientes en tu recepción: " + respuesta.total;

  // El filtro se arma con las recepciones que aparecen en los paquetes
  const elegida = $("filtroRecepcion").value;
  const recepciones = [...new Set(listaPaquetes.map(function (p) { return p.recepcion; }))].sort();
  $("filtroRecepcion").replaceChildren(new Option("Todas las recepciones", ""));
  recepciones.forEach(function (nombre) { $("filtroRecepcion").add(new Option(nombre, nombre)); });
  if (recepciones.includes(elegida)) $("filtroRecepcion").value = elegida;

  dibujarLista();
}

function dibujarLista() {
  const texto = $("buscar").value.trim().toLowerCase();
  const recepcion = $("filtroRecepcion").value;
  const estado = $("filtroEstado").value;
  const esJefe = sesion.rol === "administrador";

  const visibles = listaPaquetes.filter(function (p) {
    const contenido = [p.id, p.fecha, p.empresa, p.mensajero, p.identidad, p.para].join(" ").toLowerCase();
    return contenido.includes(texto) && (!recepcion || p.recepcion === recepcion) && (!estado || leerEstado(p) === estado);
  });

  $("filas").innerHTML = "";
  visibles.forEach(function (p) {
    const fila = $("filas").insertRow();
    agregarCelda(fila, "Código", p.id);
    agregarCelda(fila, "Fecha", p.fecha);
    agregarCelda(fila, "Empresa", p.empresa);
    agregarCelda(fila, "Lo trajo", p.mensajero);
    agregarCelda(fila, "Identidad", p.identidad);
    agregarCelda(fila, "Para", p.para);
    agregarCelda(fila, "Recepción", p.recepcion);

    const boton = document.createElement("button");
    if (esJefe) {
      const celda = agregarCelda(fila, "Estado", p.entregado ? "Entregado " + p.entregado : "Pendiente");
      celda.className = p.entregado ? "entregado" : "pendiente";
      boton.className = "secundario";
      boton.textContent = "Ver foto";
      boton.onclick = function () { verFoto(boton, p.id); };
    } else {
      boton.textContent = "Entregado";
      boton.onclick = function () { entregar(boton, p.id); };
    }
    agregarCelda(fila, esJefe ? "Foto" : "Entrega", "").appendChild(boton);
  });
  $("vacio").hidden = visibles.length > 0;
}

// La columna "entregado" está vacía mientras el paquete sigue pendiente
function leerEstado(paquete) {
  return paquete.entregado ? "Entregado" : "Pendiente";
}

// Pide un segundo toque para confirmar, por si se presionó sin querer
function entregar(boton, id) {
  if (boton.textContent === "Entregado") {
    boton.textContent = "¿Confirmar?";
    return;
  }
  trabajar(boton, "Guardando...", async function () {
    await llamarApi("entregar", { id: id });
    await cargarPaquetes();
  });
}

function agregarCelda(fila, titulo, texto) {
  const celda = fila.insertCell();
  celda.dataset.titulo = titulo;
  celda.textContent = texto;
  return celda;
}

function verFoto(boton, id) {
  trabajar(boton, "Abriendo...", async function () {
    const respuesta = await llamarApi("verFoto", { id: id });
    $("fotoGrande").src = "data:image/jpeg;base64," + respuesta.foto;
    $("ventanaFoto").showModal();
  });
}

$("cerrarFoto").onclick = function () { $("ventanaFoto").close(); };
$("buscar").oninput = dibujarLista;
$("filtroRecepcion").onchange = dibujarLista;
$("filtroEstado").onchange = dibujarLista;
$("actualizar").onclick = function () { trabajar(this, "Actualizando...", cargarPaquetes); };
