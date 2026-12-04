/**
 * App de la clienta · lógica pura (sin DOM). Lee el .json que publica el Creador de dietas
 * (formato 1, docs/dieta-json.md) y prepara lo que se pinta. Se prueba en Node.
 */
var Logica = (function () {

  var FORMATO = 1;
  var DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  var LETRAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  // Orden del súper (el mismo que las secciones del Creador). Lo que no esté aquí va al final.
  var SECCIONES = ['Fruta y verdura', 'Carnicería', 'Pescadería', 'Charcutería', 'Huevos', 'Lácteos', 'Lácteos sin lactosa',
    'Refrigerados', 'Panadería', 'Despensa', 'Conservas', 'Frutos secos', 'Bebidas', 'Congelados', 'Suplementos', 'Otros'];
  var FRACCIONES = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75 };

  function texto(v) { return v == null ? '' : String(v).trim(); }

  /** «60», «1,5», «⅓», «1 ½», «1/2», «2-3» → número; lo demás → null. */
  function numero(c) {
    var s = texto(c).replace(',', '.');
    if (!s) return null;
    var r = s.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
    if (r) return (Number(r[1]) + Number(r[2])) / 2;
    var f = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (f) return Number(f[1]) / Number(f[2]);
    var m = s.match(/^(\d+(?:\.\d+)?)?\s*([½⅓⅔¼¾])?$/);
    if (m && (m[1] || m[2])) return (m[1] ? Number(m[1]) : 0) + (m[2] ? FRACCIONES[m[2]] : 0);
    return null;
  }

  function decimal(n) { return String(Math.round(n * 10) / 10).replace('.', ','); }

  /** «60 g», «1 ud», «al gusto», «chorrito». */
  function cantidad(c, u) {
    u = texto(u); c = texto(c);
    if (u === 'al gusto') return 'al gusto';
    if (!c) return u;
    return u ? c + ' ' + u : c;
  }

  /** Comprueba que el fichero es una dieta que esta app sabe leer. Devuelve el texto del problema o ''. */
  function problema(j) {
    if (!j || typeof j !== 'object') return 'El fichero no es una dieta.';
    if (j.formato !== FORMATO) return 'Esta dieta es de un formato que la app aún no conoce (' + j.formato + '). Actualiza la app.';
    if (!j.clienta || !Array.isArray(j.comidas) || !Array.isArray(j.semana) || j.semana.length !== 7 || !j.platos || !j.alimentos) {
      return 'La dieta está incompleta.';
    }
    return '';
  }

  /** Lunes de la semana de una fecha (a mediodía, para no tropezar con los cambios de hora). */
  function lunesDe(fecha) {
    var d = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 12);
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return d;
  }
  function diaDeLaSemana(fecha) { return (fecha.getDay() + 6) % 7; }
  function fechaCorta(iso) { var p = String(iso).split('-'); return p.length === 3 ? Number(p[2]) + ' ' + MESES[Number(p[1]) - 1] : texto(iso); }

  /** Un ingrediente listo para pintar: nombre, cantidad y sus «o bien». */
  function ingrediente(j, x) {
    var a = j.alimentos[x[0]] || { n: x[0] };
    return {
      nombre: a.n, cantidad: cantidad(x[1], x[2]),
      equivalentes: (x[3] || []).map(function (q) { return { nombre: (j.alimentos[q[0]] || { n: q[0] }).n, cantidad: cantidad(q[1], q[2]) }; })
    };
  }

  function plato(j, id) {
    var p = j.platos[id];
    if (!p) return null;
    return { id: id, nombre: p.n, preparacion: p.p || '', nut: p.nut || null, ingredientes: p.i.map(function (x) { return ingrediente(j, x); }) };
  }

  /** Las comidas de un día (0 = lunes): [{ nombre, hora, libre, opciones: [plato del día, …alternativas], bebidas: [la de siempre, …otras] }]. */
  function comidasDelDia(j, dia) {
    var d = j.semana[dia] || {};
    return j.comidas.filter(function (c) { return c.d.indexOf(dia) !== -1 && d[c.id]; }).map(function (c) {
      var e = d[c.id];
      if (e === 'LIBRE') return { id: c.id, nombre: c.n, hora: c.h, opcional: !!c.o, libre: true, opciones: [], bebidas: [] };
      return { id: c.id, nombre: c.n, hora: c.h, opcional: !!c.o, libre: false, opciones: e.map(function (id) { return plato(j, id); }).filter(Boolean),
        bebidas: (c.b || []).map(function (id) { return plato(j, id); }).filter(Boolean) };
    });
  }

  /** La semana de un vistazo: por día, cada comida con su plato y cuántas alternativas tiene. */
  function semana(j) {
    return j.semana.map(function (d, i) {
      return { dia: i, nombre: DIAS[i], comidas: comidasDelDia(j, i).map(function (c) {
        return { nombre: c.nombre, opcional: c.opcional, plato: c.libre ? 'Libre' : (c.opciones[0] || {}).nombre, alternativas: c.libre ? 0 : c.opciones.length - 1 };
      }) };
    });
  }

  /**
   * Lista de la compra: los ingredientes de los platos del día y de las bebidas de toda la semana (no las
   * alternativas), sumados por unidad y agrupados por sección del súper.
   * → [{ seccion, items: [{ id, nombre, cantidad }] }]
   */
  /** Dieta «por opciones»: sin días, cada comida con varias opciones (las de semana[0]). */
  function porOpciones(j) { return !!j && j.modo === 'opciones'; }

  function compra(j) {
    if (porOpciones(j)) return compraOpciones(j);
    var por = {};
    j.semana.forEach(function (d, dia) {
      j.comidas.forEach(function (c) {
        var e = d[c.id];
        if (!e || e === 'LIBRE' || c.d.indexOf(dia) === -1 || !j.platos[e[0]]) return;
        // El plato del día y la bebida de esa comida (la primera: las demás son alternativas).
        j.platos[e[0]].i.concat(c.b && j.platos[c.b[0]] ? j.platos[c.b[0]].i : []).forEach(function (x) {
          var a = por[x[0]] || (por[x[0]] = { id: x[0], veces: 0, sumas: {}, sueltas: false, soloOpcional: true });
          a.veces++;
          if (!c.o) a.soloOpcional = false;
          var n = numero(x[1]), u = texto(x[2]);
          if (u === 'al gusto') return;
          if (n == null) { a.sueltas = true; return; }
          a.sumas[u] = (a.sumas[u] || 0) + n;
        });
      });
    });
    var secciones = {};
    Object.keys(por).forEach(function (id) {
      var a = por[id], al = j.alimentos[id] || { n: id, s: 'Otros' };
      var partes = Object.keys(a.sumas).map(function (u) {
        var n = a.sumas[u];
        if (u === 'g' && n >= 1000) return decimal(n / 1000) + ' kg';
        if (u === 'ml' && n >= 1000) return decimal(n / 1000) + ' l';
        return cantidad(decimal(n), u);
      });
      var cant = partes.length ? partes.join(' + ') : 'para ' + a.veces + (a.veces === 1 ? ' comida' : ' comidas');
      var s = al.s || 'Otros';
      (secciones[s] = secciones[s] || []).push({ id: id, nombre: al.n, cantidad: cant, opcional: a.soloOpcional });
    });
    var orden = SECCIONES.slice();
    Object.keys(secciones).sort().forEach(function (s) { if (orden.indexOf(s) === -1) orden.push(s); });
    return orden.filter(function (s) { return secciones[s]; }).map(function (s) {
      return { seccion: s, items: secciones[s].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }) };
    });
  }

  /** Por opciones: todo lo que usan sus opciones, sin cantidades (depende de lo que elija cada día). */
  function compraOpciones(j) {
    var por = {};
    j.comidas.forEach(function (c) {
      var e = j.semana[0][c.id];
      if (!e || e === 'LIBRE') return;
      e.concat(c.b || []).forEach(function (pid) {
        (j.platos[pid] ? j.platos[pid].i : []).forEach(function (x) {
          var a = por[x[0]] || (por[x[0]] = { id: x[0], soloOpcional: true });
          if (!c.o) a.soloOpcional = false;
        });
      });
    });
    var secciones = {};
    Object.keys(por).forEach(function (id) {
      var al = j.alimentos[id] || { n: id, s: 'Otros' }, s = al.s || 'Otros';
      (secciones[s] = secciones[s] || []).push({ id: id, nombre: al.n, cantidad: '', opcional: por[id].soloOpcional });
    });
    var orden = SECCIONES.slice();
    Object.keys(secciones).sort().forEach(function (s) { if (orden.indexOf(s) === -1) orden.push(s); });
    return orden.filter(function (s) { return secciones[s]; }).map(function (s) {
      return { seccion: s, items: secciones[s].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }) };
    });
  }

  /** Recomendaciones: primero las páginas fijas (cómo trabajamos…), luego las demás. */
  function recomendaciones(j) {
    var r = j.recomendaciones || [];
    return r.filter(function (x) { return x.pg; }).concat(r.filter(function (x) { return !x.pg; }));
  }

  // --- Mi consulta: imprescindibles, consejo del día y presentación de una dieta nueva ------

  /** Lo marcado ★ por Denise (recomendaciones y tablas, sin las páginas fijas). */
  function imprescindibles(j) {
    return (j.recomendaciones || []).filter(function (r) { return r.imp && !r.pg; })
      .concat((j.tablas || []).filter(function (t) { return t.imp; }));
  }

  /** Frases sueltas para el consejo del día: primero las de las imprescindibles, luego el resto. */
  function consejos(j) {
    var recs = (j.recomendaciones || []).filter(function (r) { return !r.pg; });
    var orden = recs.filter(function (r) { return r.imp; }).concat(recs.filter(function (r) { return !r.imp; }));
    var out = [];
    orden.forEach(function (r) { (r.l || []).forEach(function (l) { if (texto(l)) out.push({ titulo: r.t, texto: texto(l) }); }); });
    return out;
  }

  /** El consejo de un día: va rotando, uno distinto cada día (el mismo durante todo el día). */
  function consejoDelDia(j, fecha) {
    var c = consejos(j);
    if (!c.length) return null;
    var dia = Math.floor(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / 86400000);
    return c[dia % c.length];
  }

  /** Pantallas de «Lo importante de tu plan» al llegar una dieta nueva: la nota y las imprescindibles. */
  function presentacion(j) {
    var out = [];
    if (texto(j.nota)) out.push({ titulo: 'Nota de tu dietista', nota: true, lineas: String(j.nota).split(/\n+/).map(texto).filter(Boolean) });
    imprescindibles(j).forEach(function (r) {
      out.push({ titulo: r.t, lineas: r.l ? r.l.slice() : (r.p || []).map(function (x) { return x[0] + (x[1] ? ' · ' + x[1] : ''); }) });
    });
    return out;
  }

  // --- «Mi revisión»: el formulario antes de cada cita ----------------------------------------
  // Decidido con Denise (2026-12). Dos cuestionarios según la clienta (su ficha → «Su revisión»):
  //   «con videollamada» → BREVE · «solo cuestionario» (o sin elegir) → COMPLETO (sus 12 preguntas).
  // Después, sus MEDIDAS (mujer u hombre) y, si Denise no lo ha quitado, sus FOTOS (opcionales).
  // tipo: opciones · texto · numero · caritas (bien/regular/mal) · escala10 · seccion (solo un título).
  // «si»: la pregunta solo sale si la otra tiene una de esas respuestas.
  var SI_NO_MEDIAS = ['Sí', 'A medias', 'No'];
  var CARITAS = [['Bien', '🙂'], ['Regular', '😐'], ['Mal', '🙁']];
  var PORQUE = { id: 'seguido', en: ['No', 'A medias'] };

  var BREVE = [
    { id: 'seguido', tipo: 'opciones', texto: '¿Has podido seguir el plan?', opciones: SI_NO_MEDIAS },
    { id: 'seguido_porque', tipo: 'texto', texto: '¿Por qué?', si: PORQUE },
    { id: 'sensaciones', tipo: 'texto', texto: '¿Cómo te sientes?', ayuda: 'Tus sensaciones estas semanas, con tus palabras.' },
    { id: 'energia', tipo: 'caritas', texto: 'Energía' },
    { id: 'hambre', tipo: 'caritas', texto: 'Hambre', ayuda: '🙂 = la llevas bien, sin pasar hambre.' },
    { id: 'descanso', tipo: 'caritas', texto: 'Descanso' },
    { id: 'digestiones', tipo: 'caritas', texto: 'Digestiones' },
    { id: 'entreno', tipo: 'caritas', texto: 'Entreno' }
  ];

  var COMPLETO = [
    { id: 'seguido', tipo: 'opciones', texto: '1. ¿Has seguido al completo la dieta pautada?', opciones: SI_NO_MEDIAS },
    { id: 'seguido_porque', tipo: 'texto', texto: '¿Por qué?', si: PORQUE },
    { id: 'fuera_plan', tipo: 'texto', texto: '2. ¿Cuántos días a la semana has hecho comidas fuera del plan?' },
    { id: 'hambre10', tipo: 'escala10', texto: '3. ¿Cómo ha sido tu sensación de hambre con la dieta?', extremos: ['Nada de hambre', 'Mucha'] },
    { id: 'ansiedad', tipo: 'texto', texto: '4. ¿Has tenido ansiedad, ganas de picar entre horas o de comer dulce o procesados?' },
    { id: 'agua', tipo: 'opciones', texto: '5. ¿Has bebido suficiente agua? ¿Llegas al litro y medio?', opciones: ['Sí', 'Algunos días', 'No'] },
    { id: 'ejercicio', tipo: 'opciones', texto: '6. ¿Has cumplido tus objetivos de ejercicio o entreno semanal?', opciones: SI_NO_MEDIAS },
    { id: 'descanso_bien', tipo: 'opciones', texto: '7. ¿Has descansado bien por las noches?', opciones: SI_NO_MEDIAS },
    { id: 'descanso_porque', tipo: 'texto', texto: '¿A qué crees que es debido? (estrés, cafeína, trabajo…)', si: { id: 'descanso_bien', en: ['No', 'A medias'] } },
    { id: 'energia_texto', tipo: 'texto', texto: '8. ¿Cómo has notado tu energía o cansancio durante el día?' },
    { id: 'rendimiento', tipo: 'texto', texto: '9. ¿Has notado cambios en los entrenamientos de fuerza o en el rendimiento?' },
    { id: 'comoda', tipo: 'opciones', texto: '10. ¿Te sientes cómodo/a con la dieta? ¿Se adapta a tu día a día?', opciones: SI_NO_MEDIAS },
    { id: 'comoda_falla', tipo: 'texto', texto: '¿Dónde sientes que falla?', si: { id: 'comoda', en: ['No', 'A medias'] } },
    { id: 'gustos', tipo: 'texto', texto: '11. ¿Se adapta a tus gustos? ¿Echas en falta algún alimento, o quitarías alguno que no te guste o no te siente bien?' },
    { id: 'observaciones', tipo: 'texto', texto: '12. Otras observaciones', ayuda: 'Hinchazón, estreñimiento, gases, ansiedad, motivación… o dudas que tengas.' }
  ];

  var BASCULA = 'Solo si tienes báscula inteligente o vienes a consulta.';
  function medidas(sexo) {
    var m = [{ id: 'peso', tipo: 'numero', texto: 'Peso (kg)', ayuda: 'Mejor en ayunas.' },
      { id: 'cintura_alta', tipo: 'numero', texto: 'Cintura alta (cm)' },
      { id: 'cintura_abdomen', tipo: 'numero', texto: 'Cintura abdomen, a la altura del ombligo (cm)' }];
    if (sexo !== 'hombre') m.push({ id: 'cadera', tipo: 'numero', texto: 'Cadera (cm)' });
    if (sexo !== 'mujer') m.push({ id: 'pectoral', tipo: 'numero', texto: 'Pectoral (cm)' });
    return m.concat([{ id: 'brazo', tipo: 'numero', texto: 'Brazo derecho (cm)' },
      { id: 'pierna', tipo: 'numero', texto: 'Pierna derecha (cm)' },
      { id: 'gemelo', tipo: 'numero', texto: 'Gemelo (cm)' },
      { id: 'grasa', tipo: 'numero', texto: '% de grasa', ayuda: BASCULA },
      { id: 'musculo', tipo: 'numero', texto: 'Masa muscular (kg)', ayuda: BASCULA }]);
  }

  var VISTAS_FOTO = [['frente', 'De frente'], ['perfil', 'De perfil'], ['espalda', 'De espalda']];

  /** Cómo es SU revisión (lo manda el portal con la cita): { modo, sexo, fotos, video }. */
  function ajustesRevision(cita) {
    var r = (cita && cita.revision) || {};
    return { modo: r.modo === 'con videollamada' ? 'breve' : 'completo', sexo: r.sexo || '', fotos: r.fotos !== false, video: r.video || '' };
  }

  /** Todas sus preguntas, en orden (con los títulos de sección). */
  function preguntas(aj) {
    aj = aj || ajustesRevision(null);
    return [{ id: 's-cuestionario', tipo: 'seccion', texto: aj.modo === 'breve' ? 'Cómo te ha ido' : 'Cuestionario de valoración' }]
      .concat(aj.modo === 'breve' ? BREVE : COMPLETO)
      .concat([{ id: 's-medidas', tipo: 'seccion', texto: 'Tus medidas', medidas: true }], medidas(aj.sexo));
  }

  /** ¿Se ve esta pregunta con lo que lleva contestado? */
  function visible(p, valores) {
    if (!p.si) return true;
    return p.si.en.indexOf(String(valores[p.si.id] || '')) !== -1;
  }

  function textoRespuesta(p, v) {
    if (p.tipo === 'escala10') return v + ' de 10 (1 = ' + p.extremos[0].toLowerCase() + ', 10 = ' + p.extremos[1].toLowerCase() + ')';
    if (p.tipo === 'caritas') { var c = CARITAS.filter(function (x) { return x[0] === v; })[0]; return c ? c[1] + ' ' + v : v; }
    return v;
  }

  /** Respuestas del formulario → [[pregunta, respuesta]…] para el portal. Solo las que se ven. */
  function respuestasParaEnviar(valores, aj) {
    return preguntas(aj).filter(function (p) { return p.tipo !== 'seccion' && visible(p, valores); }).map(function (p) {
      var v = valores[p.id] == null ? '' : String(valores[p.id]).trim();
      return [(p.id === 'peso' || /\(cm\)|grasa|muscular/.test(p.texto) ? 'Medida · ' : '') + p.texto, v ? textoRespuesta(p, v) : ''];
    });
  }

  function hayRespuestas(valores, aj, fotos) {
    if (fotos && Object.keys(fotos).length) return true;
    return preguntas(aj).some(function (p) { return p.tipo !== 'seccion' && visible(p, valores) && valores[p.id] != null && String(valores[p.id]).trim(); });
  }

  /** Días que faltan de hoy (Date) a una fecha «AAAA-MM-DD» (0 = hoy, negativo = ya pasó). */
  function diasHasta(hoy, iso) {
    var p = String(iso).split('-');
    return Math.round((Date.UTC(+p[0], p[1] - 1, +p[2]) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 86400000);
  }

  /** «Martes 24 nov» */
  function fechaLarga(iso) {
    var p = String(iso).split('-'), d = new Date(+p[0], p[1] - 1, +p[2], 12);
    return DIAS[(d.getDay() + 6) % 7] + ' ' + Number(p[2]) + ' ' + MESES[Number(p[1]) - 1];
  }

  /** Avisar (punto rojo) cuando la revisión está abierta, sin enviar, y faltan 3 días o menos. */
  function avisarRevision(cita, hoy) {
    return !!(cita && cita.abierta && !cita.enviada && diasHasta(hoy, cita.fecha) <= 3);
  }

  /** Total del día, si Denise ha decidido enseñarlo (mostrarNutricion). */
  function nutricionDelDia(j, dia) {
    if (!j.ajustes || !j.ajustes.mostrarNutricion || !j.nutricion || !j.nutricion.dias) return null;
    return j.nutricion.dias[dia] || null;
  }

  /** El código del enlace personal («…/?k=abc…» o el antiguo «…/#k=abc…»), o ''. Vale un enlace pegado entero. */
  function codigoDeEnlace(texto) {
    var m = String(texto || '').match(/[?#&]k=([a-fA-F0-9]{32})(?![a-fA-F0-9])/);
    return m ? m[1].toLowerCase() : '';
  }

  /** La dirección del portal para pedir la dieta (con la versión que ya tiene, para no bajarla otra vez). */
  function urlPortal(portal, codigo, version) {
    return portal + (portal.indexOf('?') === -1 ? '?' : '&') + 'k=' + encodeURIComponent(codigo) + (version ? '&v=' + encodeURIComponent(version) : '');
  }

  /**
   * Qué hacer con lo que contesta el portal:
   *   { usar: dieta } · { nada: true } (no hay cambios, o no se pudo comprobar) ·
   *   { olvidar: mensaje } (enlace revocado: se borra la dieta del móvil) · { aviso: mensaje }
   */
  function decidir(r) {
    if (!r || typeof r !== 'object') return { nada: true };
    if (r.ok && r.dieta) return problema(r.dieta) ? { aviso: problema(r.dieta) } : { usar: r.dieta };
    if (r.ok) return { nada: true };
    if (r.codigo === 'no_valido') return { olvidar: r.mensaje };
    if (r.codigo === 'sin_dieta') return { aviso: r.mensaje };
    return { nada: true };
  }

  return {
    FORMATO: FORMATO, codigoDeEnlace: codigoDeEnlace, urlPortal: urlPortal, decidir: decidir, DIAS: DIAS, LETRAS: LETRAS, MESES: MESES,
    numero: numero, cantidad: cantidad, problema: problema, lunesDe: lunesDe, diaDeLaSemana: diaDeLaSemana,
    fechaCorta: fechaCorta, porOpciones: porOpciones, imprescindibles: imprescindibles, consejos: consejos,
    consejoDelDia: consejoDelDia, presentacion: presentacion,
    preguntas: preguntas, ajustesRevision: ajustesRevision, visible: visible, CARITAS: CARITAS, VISTAS_FOTO: VISTAS_FOTO,
    respuestasParaEnviar: respuestasParaEnviar, hayRespuestas: hayRespuestas, diasHasta: diasHasta,
    fechaLarga: fechaLarga, avisarRevision: avisarRevision, comidasDelDia: comidasDelDia, semana: semana, compra: compra,
    recomendaciones: recomendaciones, nutricionDelDia: nutricionDelDia
  };
})();
