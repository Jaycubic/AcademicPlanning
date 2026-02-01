const AcademicCalendar = require('./models/AcademicCalendar');
const HolidayList = require('./models/HolidayList');
const sequelize = require('./config/connection');

async function check() {
  try {
    const events = await AcademicCalendar.findAll();
    console.log('Events Count:', events.length);
    if (events.length > 0) console.log('First Event:', JSON.stringify(events[0], null, 2));

    const holidays = await HolidayList.findAll();
    console.log('Holidays Count:', holidays.length);
    if (holidays.length > 0) console.log('First Holiday:', JSON.stringify(holidays[0], null, 2));
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await sequelize.close();
  }
}

check();
