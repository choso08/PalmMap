/**
 * The strings in European Portuguese. **This is the source table.**
 *
 * `en.ts` is typed against this file, so a key added here and forgotten there
 * is a compile error. When changing one, change both.
 *
 * The text itself stays in Portuguese — it is what the app shows to Portuguese
 * speakers. Only these comments are in English.
 *
 * ## Why there are functions and not only text
 *
 * Wherever a number or a name goes in, the key is a function. That is not
 * decoration: Portuguese says "Vire à esquerda **para** a Rua Augusta" and
 * English "Turn left **onto** Rua Augusta". If the sentences were assembled
 * outside from translated pieces, one language would end up with the other's
 * grammar. This way each language builds its own whole sentences.
 */

export const pt = {
  /** The languages' own names, for the settings screen. */
  languages: {
    auto: 'Automático',
    pt: 'Português',
    en: 'Inglês',
  },

  /**
   * Units and the way numbers are written.
   *
   * The decimal separator is what shows the most: Portuguese writes 12,4 km and
   * English 12.4 km. Getting this wrong is the kind of detail that makes an app
   * look badly translated.
   */
  units: {
    decimal: ',',
    metres: 'm',
    kilometres: 'km',
    minutes: 'min',
    hours: 'h',
    hectares: 'ha',
    squareMetres: 'm²',
    squareKilometres: 'km²',
    kmh: 'km/h',
    /**
     * The same units spelt out, for the voice.
     *
     * A written "m" reads in an instant; read aloud it comes out as "em". The
     * kind of detail that makes a voice sound like a badly programmed robot.
     */
    metresSpoken: 'metros',
    kilometresSpoken: 'quilómetros',
  },

  common: {
    close: 'Fechar',
    cancel: 'Cancelar',
    clear: 'Limpar',
    undo: 'Anular',
    refresh: 'Atualizar',
    saved: 'guardado',
    failed: 'Não foi possível.',
    listFailed: 'Não foi possível obter a lista.',
  },

  nearby: {
    title: 'Perto de si',
    alerts: 'Avisos',
    alertsCount: (n: number) => `${n} avisos`,
    none: 'Sem paragens nem estações por perto.',
    noPosition: 'Sem posição: abra o mapa onde quer ver.',
    noAlerts: 'Sem avisos de serviço.',
    alertsFailed: 'Não foi possível obter os avisos.',
    until: (date: string) => `até ${date}`,
  },
  tabs: {
    nearby: 'Transportes',
    explore: 'Explorar',
    go: 'Ir',
    saved: 'Guardados',
    settings: 'Definições',
  },
  streetView: {
    title: 'Vista de rua',
    layer: 'Vista de rua',
    taken: (date: string) => `Foto de ${date}`,
    moreDates: 'Outras datas',
    failed: 'Não foi possível abrir a foto.',
    dragHint: 'Arraste para olhar à volta, belisque para ampliar',
    back: 'Foto anterior',
    forward: 'Foto seguinte',
    credit: (author: string | null, source: string) => `${author ? `© ${author}, ` : ''}CC BY-SA 4.0, ${source}`,
    none: 'Sem fotos aqui. As ruas com fotos estão a laranja.',
    noneWithMapillary: 'Sem fotos aqui. As ruas com fotos estão a laranja e a verde.',
    open: 'Vista de rua',
  },
  labels: {
    title: 'Etiquetas',
    add: 'Nova etiqueta',
    newTitle: 'Nova etiqueta',
    editTitle: 'Editar etiqueta',
    save: 'Guardar',
    namePlaceholder: 'Nome (ex.: Ginásio, Casa da mãe)',
    colour: 'Cor',
    icon: 'Ícone',
    emojiPlaceholder: 'Ou escreva um emoji 🙂',
    setPlace: 'Escolher o sítio',
    changePlace: 'Mudar o sítio',
    clearPlace: 'Tirar o sítio',
    delete: 'Apagar etiqueta',
    deleteTitle: (name: string) => `Apagar «${name}»?`,
    setTitle: (name: string) => `Sítio de «${name}»`,
    remove: 'Tirar o sítio',
    setHere: 'Pôr aqui',
    label: 'Etiqueta',
    full: (max: number) => `Já tem ${max} etiquetas, o máximo. Apague uma para fazer outra.`,
  },
  layers: {
    open: 'Camadas do mapa',
    mapType: 'Tipo de mapa',
    details: 'Detalhes do mapa',
    tools: 'Ferramentas',
    measure: 'Medir distância ou área',
  },
  suggestion: {
    goingTo: (name: string) => `Vai para ${name}?`,
    never: 'Não sugerir mais',
    neverDone: 'Sugestões desligadas. Pode voltar a ligá-las em Definições, Notificações.',
  },
  parked: {
    paidUntil: (clock: string) => `Pago até às ${clock}`,
    paidFor: 'Pago por',
    noticeTitle: 'O estacionamento está a acabar',
    noticeBody: (clock: string) => `O tempo pago acaba às ${clock}.`,
    noticeOff: 'Sem notificações: o aviso não vem.',
    car: 'Carro',
    title: 'O seu carro',
    saveHere: 'Guardar onde estou',
    saveHereAsk: 'Guardar aqui onde deixou o carro?',
    ago: (minutes: number) =>
      minutes < 1
        ? 'agora'
        : minutes < 60
          ? `há ${minutes} min`
          : minutes < 1440
            ? `há ${Math.round(minutes / 60)} h`
            : `há ${Math.round(minutes / 1440)} dias`,
    parkedAgo: (ago: string) => `Estacionado ${ago}`,
    forget: 'Esquecer o carro',
    walkToCar: 'Ande até ao carro',
    walkVoice: (distance: string) => `Ande até ao carro, a ${distance}.`,
    includesWalk: (time: string, distance: string) =>
      `Inclui ${time} a pé até ao carro (${distance}).`,
  },
  saved: {
    home: 'Casa',
    work: 'Trabalho',
    set: 'Definir',
    unset: (name: string) => `${name} (por definir)`,
    clear: 'Apagar',
    changeHint: 'Manter premido para mudar',
    change: 'Mudar',
    setHomeTitle: 'Definir casa',
    setWorkTitle: 'Definir trabalho',
    addressPlaceholder: 'Escreva a morada',
    useCurrentLocation: 'Usar a localização atual',
    chooseOnMap: 'Escolher no mapa',
    removeHome: 'Remover casa',
    removeWork: 'Remover trabalho',
    pinHint: 'Mova o mapa para pôr o pino no sítio',
    setHomeHere: 'Definir casa aqui',
    setWorkHere: 'Definir trabalho aqui',
    lines: 'Linhas',
    arriving: 'A chegar',
    stops: 'Paragens',
    title: 'Guardados',
    favourites: 'Sítios guardados',
    recents: 'Recentes',
    empty: 'Ainda não guardou nenhum sítio.',
  },
  directions: {
    title: 'Direções',
    open: 'Direções',
    from: 'Origem',
    to: 'Destino',
    myLocation: 'A minha localização',
    fromPlaceholder: 'De onde parte?',
    toPlaceholder: 'Para onde vai?',
    swap: 'Trocar origem e destino',
    show: 'Ver percurso',
    needDestination: 'Escolha um destino.',
    fromLabel: (name: string) => `De: ${name}`,
  },
  search: {
    removeRecent: 'Esquecer este recente',
    placeholder: 'Pesquisar aqui',
    stopPlaceholder: 'Procurar uma paragem pelo caminho',
    failed: 'Não foi possível pesquisar.',
    failedStatus: (status: number) =>
      `O serviço de pesquisa recusou (resposta ${status}). Tente daqui a pouco.`,
    failedTimeout: 'O serviço de pesquisa não respondeu a tempo.',
    failedOther: 'Resposta inválida do serviço de pesquisa.',
    noResults: 'Sem resultados.',
    saved: 'Guardados',
    recents: 'Últimos destinos',
    mapPoint: 'Ponto no mapa',
    linkNotFound: (text: string) => `Não encontrei "${text}".`,
    voice: 'Pesquisar por voz',
    voicePrompt: 'Diga para onde quer ir',
  },

  /** The category buttons, and the name of what is found at each pin. */
  categories: {
    noneOpen: 'Nada aberto agora aqui.',
    openNow: 'Aberto agora',
    restaurants: 'Restaurantes',
    cafes: 'Cafés',
    pharmacies: 'Farmácias',
    fuel: 'Combustível',
    supermarkets: 'Supermercados',
    atm: 'Multibanco',
    parking: 'Estacionamento',
    health: 'Saúde',
  },

  /** What each OpenStreetMap tag means, for the place card. */
  placeKinds: {
    restaurant: 'Restaurante',
    fast_food: 'Comida rápida',
    cafe: 'Café',
    bar: 'Bar',
    pub: 'Cervejaria',
    pharmacy: 'Farmácia',
    fuel: 'Posto de combustível',
    charging_station: 'Carregamento elétrico',
    bank: 'Banco',
    atm: 'Multibanco',
    hospital: 'Hospital',
    clinic: 'Clínica',
    doctors: 'Consultório',
    dentist: 'Dentista',
    parking: 'Estacionamento',
    post_office: 'Correios',
    supermarket: 'Supermercado',
    convenience: 'Mercearia',
    bakery: 'Padaria',
    butcher: 'Talho',
    clothes: 'Roupa',
    hairdresser: 'Cabeleireiro',
    car_repair: 'Oficina',
    hotel: 'Hotel',
    hostel: 'Hostel',
    guest_house: 'Alojamento',
    museum: 'Museu',
    attraction: 'Ponto de interesse',
    school: 'Escola',
    university: 'Universidade',
  },

  place: {
    route: 'Direções',
    photosCredit: (sources: string) => `Fotos: ${sources}`,
    fuelPrice: (price: number, unit: string) =>
      `${price.toFixed(3).replace('.', ',')} €/${unit === 'litro' ? 'l' : unit}`,
    fuelSource: (when: string) => `Preços da DGEG, de ${when}`,
    fuelSourceTankerkoenig: 'Preços do Tankerkönig (MTS-K, CC BY 4.0)',
    chargerPlug: (type: string, kw: number | null, count: number) =>
      `${type || 'Tomada'}${kw ? `, ${String(Math.round(kw * 10) / 10).replace('.', ',')} kW` : ''}${count > 1 ? ` (${count})` : ''}`,
    chargerCost: (cost: string) => `Preço: ${cost}`,
    chargerSource: 'Dados do Open Charge Map (CC BY 4.0)',
    fuelName: (name: string) => name,
    streetView: (sources: string) => `Vista da rua: ${sources}`,
    addWaypoint: 'Paragem',
    report: 'Reportar',
    reportTitle: 'O que está errado?',
    reportReasons: {
      gone: 'Já não existe',
      renamed: 'Mudou de nome',
      hours: 'Horário errado',
      other: 'Outro',
    },
    reportComment: 'Pormenores (opcional)',
    reportPublic: 'Vai para o OpenStreetMap como nota pública e anónima.',
    reportSend: 'Enviar',
    reportSending: 'A enviar…',
    reportSent: 'Enviado. Obrigado!',
    reportSee: 'Ver a nota',
    reportFailed: 'Não foi possível enviar.',
    reportNote: (reason: string, name: string, kind: string, comment: string) =>
      `${reason}: «${name}»${kind ? ` (${kind})` : ''}.${comment ? `\n${comment}` : ''}\n\n(Enviado pela app PalmMap)`,
    save: 'Guardar',
    unsave: 'Guardado',
    call: 'Ligar',
    website: 'Sítio',
    share: 'Partilhar',
    openNow: 'Aberto',
    closedNow: 'Fechado',
    open24h: 'Aberto 24 horas',
    closesSoon: 'Fecha em breve',
    closesAt: (time: string) => `Fecha às ${time}`,
    opensAt: (time: string) => `Abre às ${time}`,
    opensTomorrow: (time: string) => `Abre amanhã às ${time}`,
    opensOn: (day: string, time: string) => `Abre ${day} às ${time}`,
    closedAllDay: 'Fechado',
    weekdays: ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'],
    weekdaysShort: ['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.'],
  },

  route: {
    rainNote: (clock: string, percent: number | null) =>
      percent !== null
        ? `Chuva provável no destino por volta das ${clock} (${percent}%).`
        : `Chuva prevista no destino por volta das ${clock}.`,
    climbNote: (time: string, meters: number) => `Inclui ${time} pelas subidas (${meters} m).`,
    sunsetNote: (sunset: string, arrival: string) =>
      `O sol põe-se às ${sunset} e chega por volta das ${arrival}.`,
    ascent: (m: number) => `${m} m`,
    descent: (m: number) => `${m} m`,
    heightRange: (min: number, max: number) => `${min}–${max} m de altitude`,
    refreshTransit: 'Atualizar horários',
    addStop: 'Adicionar paragem',
    refuelNeeded: (km: number) => `O caminho é mais longo do que a autonomia do carro (${km} km).`,
    refuelLevel: 'O depósito agora',
    refuelLevelElectric: 'A bateria agora',
    refuelLevels: { '1': 'Cheio', '0.75': '3/4', '0.5': 'Metade', '0.25': '1/4' } as Record<string, string>,
    refuelCheapest: 'Mais barato',
    refuelFastest: 'Mais rápido',
    refuelOnTheWay: 'No caminho',
    refuelAdd: 'Adicionar paragens para abastecer',
    refuelAddElectric: 'Adicionar paragens para carregar',
    refuelBusy: 'A procurar postos no caminho',
    refuelShort: 'Numa parte do caminho não há posto ao alcance.',
    refuelNone: 'Não chega a precisar de parar.',
    refuelFailed: 'Não foi possível procurar postos.',
    calculating: 'A calcular o percurso…',
    start: 'Iniciar',
    steps: 'Passos',
    duration: 'tempo estimado',
    distance: 'distância',
    best: 'melhor',
    fastest: 'Mais rápido',
    via: (roads: string) => `por ${roads}`,
    option: (n: number) => `Opção ${n}`,
    startsAway: (distance: string) => `O percurso começa a ${distance}, na estrada mais próxima.`,
    tollsNotAvoided: 'Não foi possível evitar as portagens.',
    transitSorts: { best: 'Melhor', walk: 'Menos a pé', changes: 'Menos transbordos' },
    transitModes: { bus: 'Autocarro', metro: 'Metro', train: 'Comboio', boat: 'Barco' },
    hiddenByPrefs: (n: number) =>
      n === 1 ? '1 opção escondida pelas preferências.' : `${n} opções escondidas pelas preferências.`,
    noDirectTransit: 'Não há ligação, nem com um transbordo.',
    getBusTimetable: (size: string) => `Descarregar horários dos autocarros (${size}) para mais transbordos`,
    bikeTypes: { road: 'Estrada', normal: 'Normal', mtb: 'BTT' },
    busStop: 'Paragem',
    changeAt: (stop: string, wait: string, walk: string | null) =>
      `muda em ${stop} (${walk ? `${walk} a pé, ` : ''}espera ${wait})`,
    walkTo: (time: string, stop: string) => `${time} a pé até ${stop}`,
    walkFrom: (time: string, stop: string) => `${time} a pé de ${stop}`,
    stopCount: (n: number) => (n === 1 ? '1 paragem' : `${n} paragens`),
  },

  when: {
    now: 'Sair agora',
    departAt: (time: string, day: string) => `Partir às ${time}${day}`,
    arriveBy: (time: string, day: string) => `Chegar até às ${time}${day}`,
    tabNow: 'Agora',
    tabDepart: 'Partir',
    tabArrive: 'Chegar',
    today: 'Hoje',
    tomorrowShort: 'Amanhã',
    nowHint: 'Viagens a partir de agora',
    cancel: 'Cancelar',
    set: 'Definir',
  },

  network: {
    offline: 'Sem rede. A usar os mapas e horários guardados.',
    backOnline: 'De novo online',
  },

  guide: {
    preparing: 'A preparar a viagem…',
    walkTo: (stop: string) => `Caminhe até ${stop}`,
    walkToDestination: 'Caminhe até ao destino',
    board: (line: string, headsign: string) =>
      headsign ? `Apanhe o ${line}, sentido ${headsign}` : `Apanhe o ${line}`,
    leavesAt: (time: string, wait: string) => `Parte às ${time}, daqui a ${wait}`,
    leavingNow: (time: string) => `Parte agora, às ${time}`,
    getOffAt: (stop: string) => `Saia em ${stop}`,
    getOffNext: (stop: string) => `Saia na próxima paragem: ${stop}`,
    stopsLeft: (n: number, time: string) =>
      `${n === 1 ? 'falta 1 paragem' : `faltam ${n} paragens`}, ${time}`,
    arriveAt: (time: string) => `Chegada às ${time}`,
    arrived: 'Chegou ao destino.',
    timetable: 'horário, sem atrasos',
    end: 'Terminar',
    minimise: 'Voltar ao mapa (a viagem continua)',
    backToTrip: 'Voltar à viagem',
    noticeChannel: 'Viagem em curso',
    // The trip's timeline, Maps-style.
    walkFor: (time: string, distance: string) => `Andar ${time} (${distance})`,
    wait: (time: string) => `Espera ${time}`,
    leavesFrom: (time: string, stop: string) => `${time} de ${stop}`,
    realTime: 'tempo real',
    // What the voice says.
    boardVoice: (line: string, headsign: string, time: string) =>
      `Apanhe o ${line}${headsign ? `, sentido ${headsign}` : ''}, às ${time}.`,
    getOffNextVoice: (stop: string) => `Saia na próxima paragem, ${stop}.`,
    walkVoice: (stop: string) => `Caminhe até ${stop}.`,
    walkDestinationVoice: 'Caminhe até ao destino.',
  },

  steps: {
    title: 'Instruções',
    empty: 'Ainda não há instruções para mostrar.',
  },

  navigation: {
    muteVoice: 'Silenciar a voz',
    unmuteVoice: 'Ligar a voz',
    recalculating: 'A recalcular o percurso…',
    following: 'A seguir o percurso…',
    toDestination: 'até ao destino',
    finish: 'Terminar',
    /** Spoken once when going over the road's limit. */
    overLimitVoice: (limit: number) => `Limite de velocidade: ${limit}.`,
    then: 'Depois',
    /** On screen under the manoeuvre: "Radar a 300 m". */
    cameraAt: (label: string, distance: string) => `${label} a ${distance}`,
    recenter: 'Recentrar',
    overview: 'Ver o percurso',
    arrived: 'Chegou ao destino.',
    /**
     * What the voice says, which **is not** what is written on screen.
     *
     * The screen has room for "A recalcular o percurso…", with an ellipsis,
     * because it is a state one sees. Spoken aloud, the ellipsis does not exist
     * and the sentence ends with a full stop.
     */
    recalculatingVoice: 'A recalcular o percurso.',
    /** "In two hundred metres, turn left onto Rua Augusta." */
    inDistance: (distance: string, instruction: string) =>
      `Daqui a ${distance}, ${instruction}.`,
    cameraAhead: (label: string, distance: string) =>
      `Atenção: ${label} a ${distance}.`,
    cameraAheadLimit: (label: string, distance: string, limit: number) =>
      `Atenção: ${label} a ${distance}, limite ${limit}.`,
    /** The notification of the service that keeps navigation alive in the background. */
    noticeChannel: 'Indicações',
    alertChannel: 'Manobra próxima',
    serviceTitle: 'PalmMap a navegar',
    serviceBody: 'A seguir o percurso, mesmo com o ecrã apagado.',
    speedLimit: (kmh: number) => `${kmh}`,
    /** The unit under the speedometer's number. */
    speedUnit: 'km/h',
  },

  transit: {
    title: 'Transportes perto de si',
    subtitle: 'Carris Metropolitana, área de Lisboa',
    searching: 'A procurar paragens…',
    loadingTimes: 'A ver as horas…',
    offlineTimes: 'Sem rede. Para ver horários assim, descarregue o da Carris Metropolitana em Definições.',
    timesFailed: 'Não foi possível obter as horas de passagem.',
    stopsFailed: 'Não foi possível obter as paragens.',
    noneSoon: 'Sem passagens nas próximas 2 h.',
    goToStop: 'Ir até à paragem',
    stationsNearby: 'Estações perto',
    noPosition: 'Sem acesso ao GPS.',
    outsideArea: 'Sem horários para esta zona.',
    noScheduleHere: 'Sem horário descarregado. Está em Definições, Horários.',
    scheduleOnly: 'Horário previsto, sem tempo real.',
    now: 'agora',
    inMinutes: (n: number) => `${n} min`,
    /** A line's journey from the stop, tapped in the arrivals list. */
    fullTimetable: 'Horário completo',
    noTimesThatDay: 'Não passa neste dia.',
    timetableFailed: 'Não foi possível ler o horário.',
    favouriteLine: 'Guardar linha',
    unfavouriteLine: 'Deixar de guardar linha',
    loadingJourney: 'A ver o percurso…',
    journeyUnavailable: 'Não foi possível ver o percurso desta carreira.',
    /** A bus tapped on the map. */
    vehicleUpdated: (ago: string) => `Posição de há ${ago}`,
    vehicleNext: 'Próxima paragem',
    vehicleAt: 'Parado em',
    vehicleEnd: 'Chegou ao fim da linha',
    vehicleLate: (min: number) => `${min} min de atraso`,
    vehicleEarly: (min: number) => `${min} min adiantado`,
    vehicleOnTime: 'A horas',
    vehicleMore: (n: number) => `Mais ${n} paragens`,
    vehicleLess: 'Mostrar menos',
    vehicleNearTrip: 'Horas aproximadas',
    vehicleRefresh: 'Atualizar posição',
    vehicleNeedsTimetable: 'Descarregue os horários da Carris (Lisboa) para ver o percurso.',
    alertMore: 'Ver aviso',
    leaveTitle: 'Hora de sair',
    leaveBody: (line: string, time: string, stop: string) => `Para apanhar o ${line} às ${time} em ${stop}.`,
    leaveSet: 'Avisar à hora de sair',
    leaveOff: 'Não avisar',
    getOffTitle: 'Sai na próxima',
    reminderChannel: 'Chegada do autocarro',
    reminderTitle: (line: string, min: number) => (min > 0 ? `O ${line} chega daqui a ${min} min` : `O ${line} está a chegar`),
    reminderBody: (stop: string, dest: string) => `Em ${stop}, para ${dest}`,
    reminderDenied: 'As notificações estão desligadas para o PalmMap.',
    stopsAway: (n: number) => (n === 0 ? 'na paragem' : n === 1 ? 'a 1 paragem' : `a ${n} paragens`),
    reminderSet: 'Avisar 5 min antes',
    reminderOff: 'Tirar o aviso',
    reminderFailed: 'Não foi possível marcar o aviso.',
    vehicleNoNews: 'sem posição mais recente',
    vehiclePassed: (n: number) => `${n} paragens anteriores`,
    vehicleHere: 'O autocarro está aqui',
    vehicleOrigin: 'Origem',
    vehicleTerminus: 'Destino',
    getOffHere: 'Sair aqui',
    moreStops: (n: number, minutes: number | null) =>
      `${n === 1 ? '1 paragem' : `${n} paragens`}${minutes !== null ? `, ${minutes} min` : ''}`,
    /** The modes a stop connects with on another network. */
    kinds: {
      bus: 'Autocarro',
      train: 'Comboio',
      subway: 'Metro',
      light_rail: 'Metro de superfície',
      boat: 'Barco',
    },
  },

  measure: {
    title: 'Fita métrica',
    distance: 'Distância',
    area: 'Área',
    distanceLabel: 'distância',
    perimeterLabel: 'perímetro',
    areaLabel: 'área',
    firstPoint: 'Toque no mapa para pôr o primeiro ponto.',
    secondPoint: 'Toque outra vez para medir até lá.',
    needThird: 'Falta um ponto para fechar a forma.',
    pointCount: (n: number) => (n === 1 ? '1 ponto' : `${n} pontos`),
  },

  /** "Learn from my movements" (`LearningSettings.tsx`). */
  learning: {
    title: 'Aprender com as minhas deslocações',
    hint: 'Usa o GPS com a app fechada. Gasta mais bateria.',
    serviceTitle: 'PalmMap está a aprender',
    serviceBody: 'Ritmos e sítios frequentes. Desligue nas Definições.',
    deniedTitle: 'Sem localização "Permitir sempre"',
    deniedBody: 'Para aprender com a app fechada, a localização tem de estar em "Permitir sempre".',
    places: 'Sítios frequentes',
    none: 'Ainda nada aprendido.',
    visits: (n: number, hours: number) => `${n} ${n === 1 ? 'visita' : 'visitas'}, ${hours} h`,
    looksHome: 'Parece Casa',
    looksWork: 'Parece Trabalho',
    setHome: 'Casa',
    setWork: 'Trabalho',
    show: 'Ver no mapa',
    forget: 'Apagar o que aprendeu',
    privacy: 'Fica cifrado neste telemóvel. Não é enviado nem copiado. Sítios não visitados em 90 dias são esquecidos.',
    offTitle: 'Apagar também o que aprendeu?',
    offBody: 'Desligada, a app não aprende mais. O que já aprendeu fica, se quiser.',
    keep: 'Manter',
    forgetBody: (places: number, days: number | null) =>
      `${places} ${places === 1 ? 'sítio frequente' : 'sítios frequentes'} e os ritmos${days ? `, aprendidos ao longo de ${days} ${days === 1 ? 'dia' : 'dias'}` : ''}. Apagado, não se pode recuperar e tem de aprender tudo de novo.`,
    forgetNext: 'Continuar',
    forgetSureTitle: 'Tem a certeza?',
    forgetSureBody: 'A chave que os cifra também é destruída. Não há forma de desfazer.',
    forgetConfirm: 'Apagar para sempre',
    permissionTitle: 'Localização ainda em "Permitir sempre"',
    permissionBody: 'A app já não a usa em segundo plano. Pode baixá-la para "Permitir só durante a utilização".',
    notNow: 'Agora não',
    openSettings: 'Abrir definições',
    forgetTitle: 'Apagar tudo o que aprendeu?',
    needsPermission: 'Parado: falta a localização "Permitir sempre". Toque para dar.',
  },
  /** The web version's notice on each opening (`WebNotice.tsx`). */
  webNotice: {
    title: 'Estás na versão web',
    body:
      'Quase tudo funciona, mas o mapa precisa de rede, a navegação para se bloqueares o ecrã e não há notificações nem pesquisa por voz. No Android, a app faz isto tudo.',
    iphoneTitle: 'PalmMap no iPhone',
    iphoneBody:
      'Quase tudo funciona, mas o mapa precisa de rede, a navegação para se bloqueares o ecrã e o iPhone não deixa enviar notificações nem pesquisar por voz.',
    safariTitle: 'Estás no Safari',
    safariHint: 'Para o teres no ecrã principal como uma app: Partilhar, depois Adicionar ao ecrã principal.',
    ok: 'Percebi',
    never: 'Não mostrar outra vez',
  },
  /** Alerts of the copy outside the app (`services/backup.ts`). */
  backup: {
    restored: 'Cópia reposta. A app vai recomeçar.',
    ok: 'OK',
    foundTitle: 'Já há uma cópia nesta pasta',
    foundBody: (when: string) => `De ${when}. Repô-la, ou substituí-la pelo que está nesta app?`,
    foundRestore: 'Repor',
    foundReplace: 'Substituir',
    invalid: 'Esse ficheiro não é uma cópia do PalmMap.',
    offerTitle: 'Já usou o PalmMap?',
    offerBody: 'Pode repor as definições e os sítios guardados de uma cópia.',
    offerNo: 'Agora não',
  },

  offline: {
    loading: 'A obter a lista de mapas…',
    empty: 'Ainda não há mapas.',
    searchIn: (n: number) => `Procurar entre ${n} países`,
    zoneCount: (n: number) => (n === 1 ? '1 mapa' : `${n} mapas`),
    zonesSaved: (n: number) => (n === 1 ? '1 guardado' : `${n} guardados`),
    noMatch: 'Nenhum país com esse nome.',
    outdated: 'desatualizado',
    bundled: 'vem com a aplicação',
    removeTitle: (name: string) => `Apagar o mapa de ${name}?`,
    removeBody: 'Deixa de funcionar sem rede. Pode descarregá-lo outra vez.',
    remove: 'Apagar',
  },

  schedules: {
    searchIn: (n: number) => `Procurar entre ${n} horários`,
    noMatch: 'Nenhum horário com esse nome.',
    /** Country names for the list's groups, by ISO code. */
    countries: {
      AT: 'Áustria',
      BE: 'Bélgica',
      BG: 'Bulgária',
      CY: 'Chipre',
      CZ: 'Chéquia',
      DE: 'Alemanha',
      DK: 'Dinamarca',
      EE: 'Estónia',
      ES: 'Espanha',
      FI: 'Finlândia',
      FR: 'França',
      GR: 'Grécia',
      HR: 'Croácia',
      HU: 'Hungria',
      IE: 'Irlanda',
      IT: 'Itália',
      LT: 'Lituânia',
      LU: 'Luxemburgo',
      LV: 'Letónia',
      MT: 'Malta',
      NL: 'Países Baixos',
      PL: 'Polónia',
      PT: 'Portugal',
      RO: 'Roménia',
      SE: 'Suécia',
      SI: 'Eslovénia',
      SK: 'Eslováquia',
    } as Record<string, string>,
    loading: 'A obter a lista de horários…',
    empty: 'Ainda não há horários.',
    feedCount: (n: number) => (n === 1 ? '1 horário' : `${n} horários`),
    feedsSaved: (n: number) => (n === 1 ? '1 guardado' : `${n} guardados`),
    stationCount: (n: number) => `${n} estações`,
    expired: 'fora de prazo, descarregue outra vez',
    until: (date: string) => `até ${date}`,
    note: 'Horário previsto: os atrasos não aparecem.',
    /** `20261005` becomes "5 de outubro". */
    date: (day: number, month: number) => {
      const months = [
        'janeiro',
        'fevereiro',
        'março',
        'abril',
        'maio',
        'junho',
        'julho',
        'agosto',
        'setembro',
        'outubro',
        'novembro',
        'dezembro',
      ];
      const name = months[month - 1];
      return name ? `${day} de ${name}` : '';
    },
  },

  settings: {
    forgetTrips: (n: number) => `Esquecer as viagens aprendidas (${n})`,
    notifications: 'Notificações',
    notifyDirections: 'Indicações com a app em segundo plano',
    notifyGetOff: 'Sair na próxima paragem',
    notifyParking: 'Fim do estacionamento pago',
    notifyUpdates: 'Nova versão descarregada',
    suggestOnOpen: 'Sugestões de destino pelos hábitos',
    routeHints: 'Avisos de chuva e pôr do sol',
    climbPace: (secondsPer10m: number) => `Subidas ${secondsPer10m} s/10 m`,
    searchPlaceholder: 'Procurar nas definições',
    searchNothing: 'Nenhuma definição com esse nome.',
    title: 'Definições',
    general: 'Geral',
    transit: 'Transportes',
    dataUsage: 'Dados e armazenamento',
    mapsOnMobileData: 'Atualizar mapas de países também com dados móveis',
    storage: 'Armazenamento',
    backup: 'Cópia automática',
    backupChoose: 'Escolher pasta para a cópia',
    backupWritten: (when: string) => `Última cópia: ${when}`,
    backupFailed: 'A pasta deixou de estar acessível. Escolha outra.',
    backupChange: 'Mudar pasta',
    backupRestore: 'Restaurar uma cópia',
    storageUsed: (maps: number, timetables: number) => `Mapas ${maps} MB, horários ${timetables} MB`,
    storageUsedWeb: (timetables: number) => `Horários ${timetables} MB`,

    updateTitle: 'Há uma versão nova',
    installUnfinished: 'A instalação não terminou',
    updateNow: 'Atualizar agora',
    updateLater: 'Agora não',
    updates: 'Atualizações',
    currentVersion: (version: string) => `Está na versão ${version}`,
    checkUpdates: 'Procurar agora',
    checking: 'A procurar…',
    upToDate: 'Está na versão mais recente.',
    updateAvailable: (version: string) => `A versão ${version} já saiu`,
    updateSize: (size: string) => `${size} a descarregar`,
    downloadUpdate: 'Descarregar e instalar',
    downloadingUpdate: 'A descarregar…',
    installUpdate: 'Instalar agora',
    updateReady: 'Descarregada. Falta instalar.',
    whatsNew: 'O que mudou',
    moreChanges: (n: number) => (n === 1 ? 'E mais uma mudança' : `E mais ${n} mudanças`),
    fullChangelog: 'ver todas',

    language: 'Língua',

    appearance: 'Aspeto',
    appearanceModes: {
      system: 'Automático',
      light: 'Claro',
      dark: 'Escuro',
    },

    travelModes: {
      driving: 'Carro',
      walking: 'A pé',
      cycling: 'Bicicleta',
      transit: 'Transportes',
    },

    mapTypes: {
      map: 'Mapa',
      satellite: 'Satélite',
      transit: 'Transportes',
      satelliteTransit: 'Satélite + bus',
    },

    timeAdjustment: 'Tempo estimado',
    paceNote: (list: string) => `Ritmo aprendido: ${list}.`,
    perfTitle: 'Desempenho (esta sessão)',
    forgetPace: 'Esquecer o ritmo aprendido',
    paceLearning: 'Aprender o meu ritmo',

    satelliteDetail: 'Detalhe do satélite',
    satelliteDetails: {
      normal: 'Normal',
      alta: 'Alta',
    },
    satelliteHighHint: 'Casa a casa em Portugal, Espanha, França e parte da Alemanha. Gasta mais dados.',

    map: 'Mapa',
    trails: 'Trilhos marcados',
    trailsModes: { off: 'Não', hiking: 'A pé', cycling: 'Bicicleta', mtb: 'BTT' },
    showPlaces: 'Mostrar negócios no mapa',
    showVehicles: 'Autocarros a andar',
    showVehiclesCost: 'Até 35 MB por hora com o mapa aberto, menos com ele parado.',

    tryAgain: 'Tente novamente.',

    offlineMaps: 'Mapas de países',
    donate: 'Apoiar o PalmMap',
    donateHint: 'Donativos para metas, como pôr a app na Play Store.',
    feedback: 'Avaliar a aplicação',
    feedbackTitle: 'Avaliação',
    feedbackPlaceholder: 'O que acha? O que falta?',
    feedbackSend: 'Enviar pelo GitHub',
    requestMap: 'Falta um país? Peça-o no GitHub',
    accounts: 'Serviços com conta',
    accountsAll: 'Todos os países',
    accountCountries: { DE: 'Alemanha' } as Record<string, string>,
    accountServices: {
      tankerkoenig: 'Preços dos combustíveis nos postos da Alemanha',
      mapillary: 'Mais fotos na vista de rua, a verde, junto com as do Panoramax (laranja), que não precisa de conta',
      openchargemap: 'Fichas, potência e preço dos carregadores elétricos',
    },
    accountKey: 'Chave',
    accountShow: 'Mostrar a chave',
    accountNotSaved: 'Não foi possível guardar a chave.',
    keyChecking: 'A verificar a chave…',
    keyOk: 'Chave aceite',
    keyRefused: 'O serviço recusou esta chave: confirme se a copiou toda.',
    keyUnknown: 'Não foi possível verificar agora.',
    keyRecheck: 'Verificar de novo',
    transferTitle: 'Passar as chaves para outro aparelho',
    transferGroup: 'Noutro aparelho',
    transferGroupHint: 'Código QR, colar, cópia automática',
    transferShow: 'Mostrar código',
    transferHide: 'Esconder código',
    transferHint: 'Ler o código com a câmara do outro aparelho, ou partilhar o texto e colá-lo lá. Quem vir o código fica com as chaves.',
    transferShare: 'Partilhar o texto',
    transferPaste: 'Colar código de outro aparelho',
    transferImport: 'Guardar',
    transferDone: (n: number) => (n === 1 ? '1 chave guardada.' : `${n} chaves guardadas.`),
    transferInvalid: 'Este código não tem chaves.',
    transferCopied: 'Texto copiado.',
    transferReplace: (n: number) => (n === 1 ? 'Substitui 1 chave já guardada neste aparelho. Continuar?' : `Substitui ${n} chaves já guardadas neste aparelho. Continuar?`),
    transferNone: 'Ainda não há chaves para passar.',
    transferAsk: (n: number) => (n === 1 ? 'Guardar 1 chave de serviço vinda de outro aparelho?' : `Guardar ${n} chaves de serviços vindas de outro aparelho?`),
    keysInBackup: 'Incluir as chaves na cópia automática',
    keysInBackupHint: 'Ficam no ficheiro em texto simples.',
    accountSignup: 'Criar conta e obter a chave',
    accountsNote: 'Cada chave fica no telemóvel e só vai para o seu serviço.',
    requestService: 'Falta um serviço? Peça-o no GitHub',
    offlineMapsNote: 'Os maiores têm centenas de MB: use Wi-Fi.',

    schedules: 'Horários',

    lastCrash: 'A aplicação fechou-se sozinha',
    lastCrashForget: 'Apagar',
    navigation: 'Navegação',
    voice: 'Ler as instruções em voz alta',
    voiceRegionHint: 'Sem voz de português de Portugal instalada: instale-a no Android, em Texto para voz.',
    cameras: 'Avisar de radares',
    speedLimit: 'Avisar quando passo o limite',
    aboutText: 'Só serviços abertos e gratuitos. Mapa do OpenStreetMap.',
    webVersion: 'Versão web, para iPhone e computador',
    camerasHint: 'Só os marcados no OpenStreetMap; os móveis não aparecem.',
    tolls: 'Evitar portagens',
    tollsHint: 'Nem sempre é possível.',
    batterySaver: 'Poupar bateria a navegar',
    myCar: 'O meu carro',
    carFuels: {
      none: 'Não planear',
      diesel: 'Gasóleo',
      petrol95: 'Gasolina 95',
      petrol98: 'Gasolina 98',
      lpg: 'GPL',
      electric: 'Elétrico',
    },
    carRange: 'Autonomia com o depósito cheio',
    carRangeElectric: 'Autonomia com a bateria cheia',
    batterySaverHint: 'Lê o GPS menos vezes longe das manobras.',
    speed: 'Mostrar a velocidade',
    speedNote: 'O velocímetro do carro é que manda.',

    recents: 'Últimos destinos',
    forgetRecents: 'Esquecer os últimos destinos',
    recentsForgotten: 'Últimos destinos esquecidos',

    about: 'Acerca',
    credits: {
      weather: 'previsão da chuva',
      osm: 'dados do mapa, pesquisa e tiles',
      overpass: 'negócios e pontos de interesse',
      osrm: 'cálculo dos percursos',
      routing: 'Como se calculam os percursos.',
    },
  },

  updateNotice: {
    channel: 'Atualizações da app',
    title: (version: string) => `PalmMap ${version} descarregada`,
    body: 'Toque para instalar.',
    install: 'Instalar',
  },
  errors: {
    noRoute: 'Não há percurso entre estes pontos.',
    tooFar: {
      driving: 'Demasiado longe para ir de carro.',
      walking: 'Demasiado longe para ir a pé.',
      cycling: 'Demasiado longe para ir de bicicleta.',
    },
    routeFailed: 'Não foi possível contactar o serviço de percursos.',
    routeGeneric: 'Não foi possível calcular o percurso.',
    noLocationForRoute: 'Sem GPS não dá para calcular o percurso.',
    locationDenied: 'Sem acesso ao GPS.',
    locationUnavailable: 'À espera de sinal de GPS…',
    updateCheckFailed: 'Não foi possível procurar versões novas.',
    updateDownloadFailed: (detail: string) =>
      `Não foi possível descarregar a atualização. ${detail}`.trim(),
    updateInstallFailed: (detail: string) =>
      `Não foi possível abrir o instalador. ${detail}`.trim(),
    placesFailed: 'Não foi possível procurar locais.',
    placesBusy: 'Serviço ocupado. Tente daqui a pouco.',
    searchFailed: 'Não foi possível procurar.',
    zoomIn: 'Aproxime o mapa para procurar aqui.',
    noneOfCategory: (category: string) => `Não há ${category.toLowerCase()} nesta zona.`,
    schedulesFailed: 'Não foi possível obter os horários.',
    transitOffline: 'Sem ligação ao serviço dos autocarros.',
    transitTimeout: 'O serviço dos autocarros não respondeu a tempo.',
    transitStatus: (status: number) =>
      `O serviço dos autocarros respondeu ${status}.`,
    scheduleListFailed: 'Não foi possível obter a lista de horários.',
    scheduleDownloadFailed: (operator: string, detail: string) =>
      `Não foi possível descarregar os horários de ${operator}. ${detail}`.trim(),
    mapListFailed: 'Não foi possível obter a lista de mapas.',
    mapDownloadFailed: (region: string, detail: string) =>
      `Não foi possível descarregar o mapa de ${region}. ${detail}`.trim(),
    bundledAssetFailed: 'Não foi possível ler um ficheiro incluído na aplicação.',
    offlineNoTransit: 'Sem ligação, e nenhum horário guardado serve esta viagem.',
    noTransitStops: 'Não há paragens perto.',
  },

  /**
   * The attributions that appear on the map.
   *
   * **They are required by licence, not a courtesy.** The organisations' names
   * are not translated; the descriptive part is. For Sentinel-2 the English
   * version uses the official wording EOX asks for — translating it would be
   * worse than copying it.
   */
  attributions: {
    sentinel:
      'Sentinel-2 cloudless por EOX IT Services GmbH (contém dados Copernicus Sentinel modificados 2025)',
    orthophotos: 'Ortofotos © Direção-Geral do Território',
    pnoa: 'PNOA cedido por © Instituto Geográfico Nacional (CC BY 4.0 scne.es)',
    ign: '© IGN – Géoplateforme (Licence Ouverte Etalab 2.0)',
    bayern: '© Bayerische Vermessungsverwaltung (CC BY 4.0)',
    hessen: '© HVBG Hessen',
    rlp: '© GeoBasis-DE / LVermGeoRP (dl-de/by-2-0)',
    saarland: '© GeoBasis DE/LVGL-SL',
    bremen: '© Landesamt GeoInformation Bremen (CC BY)',
    wallonie: '© SPW – Service public de Wallonie',
    vlaanderen: '© Digitaal Vlaanderen (CC BY 4.0)',
    cuzk: '© ČÚZK (CC BY 4.0)',
    nrw: '© Geobasis NRW (dl-de/zero-2-0)',
    brandenburg: '© GeoBasis-DE/LGB (dl-de/by-2-0)',
    sachsen: '© GeoSN (dl-de/by-2-0)',
    thueringen: '© GDI-Th (dl-de/by-2-0)',
    bw: '© LGL, www.lgl-bw.de (dl-de/by-2-0)',
    sachsenAnhalt: '© GeoBasis-DE / LVermGeo ST (dl-de/by-2-0)',
    sh: '© GeoBasis-DE/LVermGeo SH (CC BY 4.0)',
    mv: '© GeoBasis-DE/M-V (CC BY 4.0)',
  },

  hints: {
    longPress: 'Toque sem largar para marcar um ponto.',
  },

  /** The kinds of speed camera, as they appear in the warning. */
  cameras: {
    speed: 'radar de velocidade',
    average: 'controlo de velocidade média',
    trafficSignals: 'radar de semáforo',
    traffic: 'controlo de trânsito',
  },

  /**
   * The navigation manoeuvres.
   *
   * The grammar lives here and not in `maneuvers.ts` on purpose: Portuguese
   * says "Vire à esquerda **para** a Rua Augusta" and English "Turn left
   * **onto** Rua Augusta". That file decides **which** manoeuvre it is; the
   * language decides how it is said.
   */
  maneuvers: {
    directions: {
      left: 'à esquerda',
      right: 'à direita',
      'slight left': 'ligeiramente à esquerda',
      'slight right': 'ligeiramente à direita',
      'sharp left': 'acentuadamente à esquerda',
      'sharp right': 'acentuadamente à direita',
      straight: 'em frente',
      uturn: 'inversão de marcha',
    } as Record<string, string>,
    sides: {
      left: 'esquerda',
      right: 'direita',
      'slight left': 'esquerda',
      'slight right': 'direita',
      'sharp left': 'esquerda',
      'sharp right': 'direita',
    } as Record<string, string>,

    onto: (text: string, street: string) => (street ? `${text} para ${street}` : text),
    departOn: (street: string) => `Siga por ${street}`,
    depart: 'Comece a viagem',
    arriveSide: (side: string) => `Chegou ao destino, à sua ${side}`,
    arrive: 'Chegou ao destino',
    uturn: 'Inverta o sentido de marcha',
    straightOn: 'Siga em frente',
    turn: (direction: string) => `Vire ${direction}`,
    turnPlain: 'Vire',
    continueOn: (street: string) => `Continue por ${street}`,
    continueStraight: 'Continue em frente',
    continueTowards: (direction: string) => `Continue ${direction}`,
    mergeSide: (side: string) => `Junte-se ao trânsito pela ${side}`,
    merge: 'Junte-se ao trânsito',
    onRampSide: (side: string) => `Entre no acesso à ${side}`,
    onRamp: 'Entre no acesso',
    offRampSide: (side: string) => `Saia pela ${side}`,
    offRamp: 'Saia',
    forkSide: (side: string) => `Na bifurcação, mantenha-se pela ${side}`,
    fork: 'Na bifurcação, siga',
    endOfRoadTurn: (direction: string) => `No fim da estrada, vire ${direction}`,
    endOfRoad: 'No fim da estrada, siga',
    roundaboutExit: (exit: number) => `Na rotunda, saia na ${exit}.ª saída`,
    roundabout: 'Na rotunda, siga',
    roundaboutTurn: (direction: string) => `Na rotunda, vire ${direction}`,
    exitRoundabout: 'Saia da rotunda',
  },
};
