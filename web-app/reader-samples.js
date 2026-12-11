/* Two bundled reading samples. They are local text, so opening them never requests narration. */
(function () {
  'use strict';

  var VERSION = 1;
  var shadowText = [
    'The Shadow of Memory',
    'An EchoReader short sample',
    'The fog came up from the water just before midnight, folding the harbour into a quiet that felt almost deliberate. Elias Vale stood at the lighthouse window and watched the beam turn through the dark. Somewhere below, a bell rang once.',
    'He had not heard that sound in twenty years. He had spent most of those years telling himself the past was a room he had locked. The sea, it seemed, had kept a copy of the key.',
    'At the foot of the stairs lay a letter, damp at the edges, addressed in a hand he knew better than his own. His sister had always drawn the final stroke of his name like a small wave. The envelope carried the same blue ink.',
    'Inside was a single sentence: The light was never meant to keep you here.',
    'He took his coat from its hook. For twenty years, Elias had tended the lamp because his sister had once promised to return by sea. Every evening he had polished the glass. Every morning he had searched the water. He had called it a duty because duty was easier to name than hope.',
    'The bell rang again. This time he followed it down the worn stone steps, across the yard and through the garden gate. Beyond the wall, a bicycle leaned against a bench. Beside it sat a woman with silver in her hair and a familiar way of holding her hands.',
    'For a moment neither of them spoke. Elias had rehearsed a hundred questions, but none survived the sight of her. She stood, and the years between them became something smaller than the distance across the path.',
    '“You found the letter,” she said.',
    'He nodded. “Why leave it at the stairs?”',
    '“I came to the gate yesterday. You were watching the sea. I thought you might need a reason to turn around.”',
    'They sat on the bench while the fog gathered beneath the garden wall. She told him about the inland town where she had lived, the work she had done and the ordinary mornings that had become a life. He told her about the cracked kitchen window, the stubborn roses and the bird that nested above the lamp each spring.',
    'There would be harder questions later. There would be answers that arrived slowly and some that never came. Tonight, they began with the things they could hold: a warm cup, a familiar voice, a place beside each other.',
    'When dawn thinned the fog, Elias climbed the tower and switched off the lamp. Boats still needed its light at night. He would still care for it. But that morning, for the first time in years, he did not stay at the window.',
    'Downstairs, his sister had put the kettle on.',
    'The end.'
  ].join('\n\n');

  var quietText = [
    'A Quiet Mind',
    'An EchoReader short sample: Begin Again',
    'A quiet mind is not an empty room. It is a room with a window open. Thoughts may arrive; they may leave. You do not need to follow each one down the street.',
    'Mara discovered this on an ordinary Tuesday. There was no retreat, no mountain and no perfect sunrise. There was a cold cup of tea on her desk, a stack of unfinished work and a bus outside that sounded as if it had an opinion about everything.',
    'She had planned to read for an hour. Instead, she had spent twenty minutes deciding where to begin. Every book on the shelf seemed to ask for a better version of her: someone rested, organised and ready to concentrate.',
    'Then she chose the smallest promise she could keep. One page. She sat by the window and opened the book where an old receipt marked her place.',
    'Take one breath and notice where you are. Let your shoulders settle if that feels comfortable. There is no special way to sit, and nothing you have to achieve before you begin. Let the room remain a room, with its traffic, its clock and its unfinished corners.',
    'Mara read the first sentence twice. On the second reading, she stopped trying to read it well. She simply followed the words. A character opened a door. Rain fell on a street she had never visited. For a moment, the world on the page became larger than the list on her desk.',
    'Her attention wandered. She remembered a message she had not answered. She wondered what to cook that evening. She noticed the cold tea. Each time, she returned to the next word without arguing with herself.',
    'Coming back is part of reading. It is not evidence that you have failed. A book does not ask you to arrive with an unbroken mind. It waits while you find your place.',
    'After one page, Mara wanted another. After two, she closed the book. The work on her desk had not disappeared. The bus outside was still loud. But she had made a little room inside the day, and she could return to it.',
    'Some days, listening is the easier doorway. Let a voice carry the sentences while you rest your eyes or finish a simple task. Some days, silence feels better. Neither choice makes the story more or less yours.',
    'When you stop, leave yourself a kind place to return. Save the page. Notice one sentence you enjoyed. You do not have to finish a chapter to have spent meaningful time with it.',
    'Begin again tomorrow, or later this afternoon. Begin with one paragraph, one page or one breath. This is not a performance. It is a way of coming home to the moment already here.',
    'Happy reading.'
  ].join('\n\n');

  function sourceBook(id, fallback) {
    var catalogue = typeof samples !== 'undefined' && Array.isArray(samples) ? samples : [];
    return catalogue.find(function (book) { return book.id === id; }) || fallback;
  }

  function sampleBook(id, sourceId, fallback, text, category) {
    var original = sourceBook(sourceId, fallback);
    return {
      id: id,
      title: original.title,
      author: original.author,
      genre: 'EchoReader sample',
      sampleCategory: category,
      tone: original.tone || '',
      color: Array.isArray(original.color) ? original.color.slice() : fallback.color.slice(),
      description: 'An included EchoReader short sample. Try reading, voices and page following before importing your own books.',
      chapters: 1,
      progress: 0,
      text: text,
      format: 'txt',
      isUserBook: false,
      isEchoSample: true
    };
  }

  window.createEchoReaderSampleBooks = function () {
    return [
      sampleBook('echo-sample-shadow', 'shadow', {
        title: 'The Shadow of Memory', author: 'Julian Vance',
        color: ['#E024E8', '#7B2CBF', '#050507']
      }, shadowText, 'Short fiction'),
      sampleBook('echo-sample-quiet', 'quiet', {
        title: 'A Quiet Mind', author: 'Dr. Leona Park',
        color: ['#00E5FF', '#1A5CFF', '#050507']
      }, quietText, 'A quiet reading moment')
    ];
  };

  window.ensureEchoReaderSamples = function (providedState) {
    var library = providedState || (typeof state === 'object' && state ? state : null);
    if (!library || !Array.isArray(library.books)) return false;
    if (Number(library.starterBooksVersion) >= VERSION) return false;

    var deleted = Array.isArray(library.deletedStarterBookIds) ? library.deletedStarterBookIds.filter(function (id) { return typeof id === 'string'; }) : [];
    var existingIds = new Set(library.books.map(function (book) { return book && book.id; }));
    var additions = window.createEchoReaderSampleBooks().filter(function (book) {
      return !existingIds.has(book.id) && !deleted.includes(book.id);
    });
    library.books = library.books.concat(additions);
    library.deletedStarterBookIds = deleted;
    library.starterBooksVersion = VERSION;
    return true;
  };
})();
