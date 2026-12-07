// Picture & listening lessons for Tiếng Anh 4.
// Images: Twemoji (c) Twitter, Inc and other contributors, CC-BY 4.0 — see img/tw/LICENSE.txt
(function () {
  const T = cp => 'img/tw/' + cp + '.svg';
  const pic = (q, cp, a, w) => ({ q, img: T(cp), a, w });

  const QA = 'What animal is this?';
  BANK_ADD('tieng-anh', {
    id: 'hinh-con-vat', name: 'Nhìn hình – Animals',
    items: [
      pic(QA, '1f418', 'elephant', ['tiger', 'horse', 'rabbit']),
      pic(QA, '1f405', 'tiger', ['lion', 'monkey', 'cow']),
      pic(QA, '1f412', 'monkey', ['bear', 'duck', 'giraffe']),
      pic(QA, '1f992', 'giraffe', ['zebra', 'elephant', 'dog']),
      pic(QA, '1f993', 'zebra', ['horse', 'panda', 'cat']),
      pic(QA, '1f40a', 'crocodile', ['snake', 'fish', 'rabbit']),
      pic(QA, '1f407', 'rabbit', ['cat', 'dog', 'kangaroo']),
      pic(QA, '1f40e', 'horse', ['cow', 'zebra', 'monkey']),
      pic(QA, '1f404', 'cow', ['horse', 'pig', 'tiger']),
      pic(QA, '1f414', 'chicken', ['duck', 'bird', 'penguin']),
      pic(QA, '1f986', 'duck', ['chicken', 'fish', 'bird']),
      pic(QA, '1f43c', 'panda', ['bear', 'cat', 'zebra']),
      pic(QA, '1f998', 'kangaroo', ['rabbit', 'monkey', 'horse']),
      pic(QA, '1f427', 'penguin', ['duck', 'chicken', 'panda']),
    ],
  });

  const QF = 'What is this?';
  BANK_ADD('tieng-anh', {
    id: 'hinh-do-an', name: 'Nhìn hình – Food and drink',
    items: [
      pic(QF, '1f35a', 'rice', ['bread', 'noodles', 'cake']),
      pic(QF, '1f35e', 'bread', ['rice', 'egg', 'candy']),
      pic(QF, '1f95b', 'milk', ['water', 'juice', 'rice']),
      pic(QF, '1f34e', 'apple', ['banana', 'orange', 'egg']),
      pic(QF, '1f34c', 'banana', ['apple', 'bread', 'milk']),
      pic(QF, '1f9c3', 'juice', ['milk', 'water', 'cake']),
      pic(QF, '1f4a7', 'water', ['milk', 'juice', 'rice']),
      pic(QF, '1f95a', 'egg', ['apple', 'bread', 'candy']),
      pic(QF, '1f35c', 'noodles', ['rice', 'bread', 'ice cream']),
      pic(QF, '1f370', 'cake', ['bread', 'candy', 'egg']),
      pic(QF, '1f366', 'ice cream', ['cake', 'milk', 'candy']),
      pic(QF, '1f36c', 'candy', ['cake', 'apple', 'ice cream']),
    ],
  });

  BANK_ADD('tieng-anh', {
    id: 'hinh-do-vat', name: 'Nhìn hình – School things & clothes',
    items: [
      pic(QF, '1f4d6', 'book', ['pen', 'ruler', 'school bag']),
      pic(QF, '1f58a', 'pen', ['book', 'ruler', 'hat']),
      pic(QF, '270f', 'pencil', ['book', 'school bag', 'shoes']),
      pic(QF, '1f4cf', 'ruler', ['pencil', 'book', 'socks']),
      pic(QF, '1f392', 'school bag', ['book', 'hat', 'jacket']),
      pic(QF, '1f455', 'T-shirt', ['dress', 'jacket', 'socks']),
      pic(QF, '1f457', 'dress', ['T-shirt', 'jeans', 'hat']),
      pic(QF, '1f45f', 'shoes', ['socks', 'hat', 'ruler']),
      pic(QF, '1f452', 'hat', ['shoes', 'dress', 'book']),
      pic(QF, '1f9e5', 'jacket', ['T-shirt', 'dress', 'socks']),
      pic(QF, '1f9e6', 'socks', ['shoes', 'hat', 'jeans']),
      pic(QF, '1f456', 'jeans', ['dress', 'T-shirt', 'socks']),
    ],
  });

  const QL = 'Nghe và chém từ em nghe được';
  const hear = (a, w) => ({ q: QL, say: a, a, w });
  BANK_ADD('tieng-anh', {
    id: 'nghe-tu', name: 'Nghe và chém – Listening',
    items: [
      hear('ship', ['sheep', 'shop', 'chip']),
      hear('sheep', ['ship', 'shop', 'cheap']),
      hear('cat', ['cap', 'cut', 'hat']),
      hear('bed', ['bad', 'red', 'bird']),
      hear('pen', ['pan', 'ten', 'pin']),
      hear('fish', ['dish', 'fifth', 'wish']),
      hear('book', ['look', 'cook', 'boot']),
      hear('rice', ['nice', 'mice', 'rise']),
      hear('horse', ['house', 'mouse', 'hose']),
      hear('kitchen', ['chicken', 'kitten', 'kite']),
      hear('Monday', ['Sunday', 'Tuesday', 'Friday']),
      hear('Thursday', ['Tuesday', 'Saturday', 'thirsty']),
      hear('thirteen', ['thirty', 'fourteen', 'three']),
      hear('fifty', ['fifteen', 'sixty', 'fifth']),
      hear('teacher', ['farmer', 'doctor', 'driver']),
      hear('swim', ['sing', 'skip', 'swing']),
      hear('sunny', ['rainy', 'windy', 'cloudy']),
      hear('library', ['classroom', 'playground', 'gym']),
      hear('Vietnam', ['Japan', 'England', 'Malaysia']),
      hear('birthday', ['bathroom', 'Thursday', 'birds']),
    ],
  });

  const QC = 'Nghe câu hỏi, chém câu trả lời đúng';
  const ask = (say, a, w) => ({ q: QC, say, a, w });
  BANK_ADD('tieng-anh', {
    id: 'nghe-cau', name: 'Nghe và chém – Câu trả lời',
    items: [
      ask('What time is it?', "It's 7 o'clock.", ["I'm ten.", "It's sunny.", 'In May.']),
      ask("What's your name?", 'My name is Lan.', ["I'm ten.", 'Yes, I can.', "It's Monday."]),
      ask('How old are you?', "I'm ten.", ['My name is Lan.', "It's sunny.", 'Yes, I can.']),
      ask('Where are you from?', "I'm from Japan.", ["I'm ten.", "It's 7 o'clock.", 'Yes, I can.']),
      ask("What's the weather like today?", "It's sunny.", ["I'm ten.", 'My name is Lan.', 'In May.']),
      ask('Can you swim?', 'Yes, I can.', ["It's sunny.", 'In May.', "I'm from Japan."]),
      ask('What day is it today?', "It's Monday.", ["I'm ten.", 'Yes, I can.', 'He is a doctor.']),
      ask('When is your birthday?', 'In May.', ['Yes, I can.', "I'm ten.", 'My name is Lan.']),
      ask('What does your father do?', 'He is a doctor.', ["It's Monday.", 'In May.', "I'm reading."]),
      ask('Where is the cat?', "It's on the bed.", ['Yes, I can.', "I'm ten.", 'He is a doctor.']),
      ask('How many books are there?', 'There are five.', ['Yes, I can.', "It's sunny.", 'My name is Lan.']),
      ask('What are you doing?', "I'm reading.", ['In May.', "I'm from Japan.", "It's sunny."]),
    ],
  });
})();
