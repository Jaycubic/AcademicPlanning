// server/constants/midTermQuestions.js

const MIDTERM_QUESTIONS_MAP = {
  1: {
    code: 'QDA1',
    statement: 'Was the course outline available on Moodle within 2 weeks of the first class for this course?',
  },
  2: {
    code: 'QDA2',
    statement: 'So far this term, is the course outline being followed?',
  },
  3: {
    code: 'QDA3',
    statement: 'Have Office Hours - when the Professor is available to meet with students - been shared with the class on Moodle?',
  },
  4: {
    code: 'QDA4',
    statement: 'Is the Professor available to meet with students, either during their advertised Office Hours or at other times?',
  },
  5: {
    code: 'QDA5',
    statement: 'Were descriptions and due dates for all assessments (except final submission/exam) available on Moodle within 2 weeks of the first class for this course?',
  },
  6: {
    code: 'QDA6',
    statement: 'KEEP: Describe 1-2 things that are already happening in class that you wish to continue. It can be something the faculty is doing or something other students are doing.',
  },
  7: {
    code: 'QDA7',
    statement: 'STOP: Describe 1-2 things you wish would stop in class. It can be something the faculty is doing or something other students are doing.',
  },
  8: {
    code: 'QDA8',
    statement: 'START: Describe 1-2 things you would like the Faculty to start doing in class or something you would like to do yourself in class.',
  },
  9: {
    code: 'QDA9',
    statement: 'Would you like to share any other feedback for the faculty?',
  },
};

/**
 * Formats a question into "Question statement as it is (QDA#)"
 * Handles raw inputs like "QDA1", partial text, or already formatted strings.
 */
function formatMidTermQuestionText(order, rawText) {
  const meta = MIDTERM_QUESTIONS_MAP[order];
  if (!meta) return rawText || `Question ${order}`;

  const trimmed = rawText ? String(rawText).trim() : '';

  // Already formatted as "... (QDA#)"
  if (trimmed.includes(`(${meta.code})`)) {
    return trimmed;
  }

  // Has full statement without the code
  if (trimmed && !trimmed.toLowerCase().includes(meta.code.toLowerCase()) && trimmed.length > 10) {
    return `${trimmed} (${meta.code})`;
  }

  // Fallback to statement with code
  return `${meta.statement} (${meta.code})`;
}

const DEFAULT_MIDTERM_QUESTIONS = Object.entries(MIDTERM_QUESTIONS_MAP).map(([order, item]) => ({
  question_order: Number(order),
  question_text: `${item.statement} (${item.code})`,
}));

module.exports = {
  MIDTERM_QUESTIONS_MAP,
  formatMidTermQuestionText,
  DEFAULT_MIDTERM_QUESTIONS,
};
