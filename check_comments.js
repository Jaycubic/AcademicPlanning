require('dotenv').config({ path: './server/.env' });
const { Op } = require('sequelize');
const EndTermSemFacultyFeedback = require('./server/models/EndTermSemFacultyFeedback');
const CommentAnalysis = require('./server/models/CommentAnalysis');

async function test() {
  try {
    const total = await EndTermSemFacultyFeedback.count();
    const hasComments = await EndTermSemFacultyFeedback.count({
      where: {
        comments: {
          [Op.and]: [{ [Op.not]: null }, { [Op.ne]: '' }],
        },
      },
    });
    
    // Check if there are any whitespace only 'comments'
    const notBlankButHasWhitespace = await EndTermSemFacultyFeedback.count({
        where: {
            comments: {
               [Op.and]: [{ [Op.not]: null }, { [Op.ne]: ' ' }, { [Op.ne]: '' }]
            }
        }
    });

    const analysed = await CommentAnalysis.count();
    
    console.log(`Total rows: ${total}`);
    console.log(`Rows with non-empty non-null comments: ${hasComments}`);
    console.log(`Analysed rows: ${analysed}`);
    
    // Sample a row to see what the comment field is
    const sample = await EndTermSemFacultyFeedback.findOne({
      where: { comments: { [Op.not]: null } },
      attributes: ['id', 'comments']
    });
    console.log('Sample comment text:', sample ? JSON.stringify(sample.comments) : 'None');
    
  } catch (err) {
    console.error(err);
  } finally {
    process.exit();
  }
}

test();
