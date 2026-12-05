/* État par défaut de l'overlay — partagé entre le serveur (Node) et les pages (navigateur). */
(function (root) {
  const DEFAULT_STATE = {
    scene: 'game', // game | starting | brb | versus | bracket | winner | end

    event: {
      name: "KING'S DUELS",
      subtitle: 'Tournoi 1v1',
      round: 'Demi-finale',
      format: 'BO5',          // BO1 | BO3 | BO5 | BO7 | FT10 ...
      floor: 'Floor 01'
    },

    p1: { name: 'Joueur 1', score: 0 },
    p2: { name: 'Joueur 2', score: 0 },

    display: {
      showScore: true,
      hudPos: 'top',     // top | bottom : position du tableau des scores
      showCasters: false,
      showTicker: true,
      transitions: true,
      sound: true,
      volume: 0.35,
      autoToasts: true
    },

    // Cadre pour la caméra du streamer (la source caméra OBS se place dessous, aux coordonnées affichées dans le panneau)
    cam: {
      scenes: { game: true, versus: false, bracket: true, winner: false, end: false },
      pos: 'br',        // tl | tr | bl | br
      size: 'm',        // s | m | l
      ratio: '16:9',    // 16:9 | 4:3 | 1:1
      label: 'STREAMER',
      tab: true,        // onglet avec le nom + LIVE
      test: false       // mire de réglage pour aligner la caméra dans OBS
    },

    casters: [
      { name: 'Caster 1', handle: '@caster1' },
      { name: 'Caster 2', handle: '@caster2' }
    ],

    ticker: [
      'Bienvenue sur le tournoi !',
      'Suivez-nous sur les réseaux pour ne rien rater',
      'Bracket et résultats en direct'
    ],

    timer: { endsAt: 0, duration: 0, label: 'Le tournoi commence dans' },

    screens: {
      startingTitle: 'LINK START',
      startingText: 'Le tournoi va bientôt commencer',
      brbTitle: 'PAUSE',
      brbText: 'Le stream reprend dans quelques instants',
      endTitle: 'MERCI D\'AVOIR REGARDÉ',
      endText: 'À très bientôt pour le prochain tournoi',
      socials: 'twitch.tv/tonstream  ◆  @toncompte'
    },

    schedule: [
      { time: '18:00', a: 'Joueur 1', b: 'Joueur 2' },
      { time: '18:30', a: 'Joueur 3', b: 'Joueur 4' },
      { time: '19:00', a: 'Joueur 5', b: 'Joueur 6' }
    ],

    bracket: {
      title: 'BRACKET',
      firstTo: 2,
      // r0 = quarts (4 matchs), r1 = demies (2), r2 = finale (1)
      // Les noms des tours suivants sont remplis automatiquement avec les vainqueurs.
      r0: [
        { a: 'Joueur 1', b: 'Joueur 8', sa: 0, sb: 0 },
        { a: 'Joueur 4', b: 'Joueur 5', sa: 0, sb: 0 },
        { a: 'Joueur 2', b: 'Joueur 7', sa: 0, sb: 0 },
        { a: 'Joueur 3', b: 'Joueur 6', sa: 0, sb: 0 }
      ],
      r1: [
        { a: '', b: '', sa: 0, sb: 0 },
        { a: '', b: '', sa: 0, sb: 0 }
      ],
      r2: [
        { a: '', b: '', sa: 0, sb: 0 }
      ]
    },

    winner: { name: '', subtitle: 'Champion du tournoi' },

    // Match du bracket actuellement chargé dans le scoreboard (ex : 'r0.1'), pour la synchro des scores
    live: '',

    // Musiques YouTube jouées par l'overlay (fondu enchaîné au changement, lecture en boucle)
    music: {
      tracks: [
        { title: '', url: '' }, { title: '', url: '' }, { title: '', url: '' },
        { title: '', url: '' }, { title: '', url: '' }, { title: '', url: '' }
      ],
      current: -1,      // index de la musique choisie
      playing: false,
      startedAt: 0,     // heure serveur du lancement (permet de reprendre au bon endroit si OBS recharge la source)
      volume: 0.4,      // 0..1
      fade: 3           // durée du fondu en secondes
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DEFAULT_STATE;
  else root.SAO_DEFAULT_STATE = DEFAULT_STATE;
})(typeof self !== 'undefined' ? self : this);
