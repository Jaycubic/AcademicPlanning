'use strict';

const AcademicCalendar = require('../../../models/AcademicCalendar');
const HolidayList = require('../../../models/HolidayList');
const { toISODate } = require('../../../service/sportsHolidayService');

const EVENT_COLOR = '#EFF6FF';
const EVENT_TEXT_COLOR = '#1E40AF';
const HOLIDAY_COLOR = '#FFF7ED';
const HOLIDAY_TEXT_COLOR = '#9A3412';

function addDays(dateISO, days) {
  const [year, month, day] = dateISO.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function getWeekday(dateISO) {
  const [year, month, day] = dateISO.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  });
}

function validateRange(name, startDate, endDate) {
  if (!String(name || '').trim()) {
    return { error: 'Event or holiday name is required.' };
  }
  const startISO = toISODate(startDate);
  const endISO = toISODate(endDate);
  if (!startISO || !endISO) {
    return { error: `${name}, Start Date, and End Date are required.` };
  }
  if (startISO !== startDate || endISO !== endDate) {
    return { error: 'Dates must use YYYY-MM-DD format.' };
  }
  if (startISO > endISO) {
    return { error: 'End Date must be on or after Start Date.' };
  }
  return { startISO, endISO };
}

function requireAdmin(req, res) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ message: 'Only administrators can manage calendar events and holidays.' });
    return false;
  }
  return true;
}

async function hasDuplicateHoliday(name, startDate, endDate, excludeId = null) {
  const candidates = await HolidayList.findAll({
    where: { date: startDate, end_date: endDate },
    attributes: ['id', 'holiday'],
    raw: true,
  });
  const normalizedName = name.trim().toLocaleLowerCase();
  return candidates.some(item =>
    String(item.id) !== String(excludeId) &&
    item.holiday.trim().toLocaleLowerCase() === normalizedName
  );
}

const calendarController = {
  async getAll(req, res) {
    try {
      const [events, holidays] = await Promise.all([
        AcademicCalendar.findAll({ order: [['start_date', 'ASC']] }),
        HolidayList.findAll({ order: [['date', 'ASC']] }),
      ]);

      const formattedEvents = events.map(event => {
        const startDate = toISODate(event.start_date);
        const endDate = toISODate(event.end_date || event.start_date);
        return {
          id: `event-${event.id}`,
          title: event.event_name,
          start: startDate,
          end: addDays(endDate, 1),
          allDay: true,
          backgroundColor: EVENT_COLOR,
          borderColor: '#BFDBFE',
          textColor: EVENT_TEXT_COLOR,
          extendedProps: {
            type: 'event',
            originalId: event.id,
            start_date: startDate,
            end_date: endDate,
          },
        };
      });

      const formattedHolidays = holidays.map(holiday => {
        const startDate = toISODate(holiday.date);
        const endDate = toISODate(holiday.end_date || holiday.date);
        return {
          id: `holiday-${holiday.id}`,
          title: holiday.holiday,
          start: startDate,
          end: addDays(endDate, 1),
          allDay: true,
          backgroundColor: HOLIDAY_COLOR,
          borderColor: '#FDBA74',
          textColor: HOLIDAY_TEXT_COLOR,
          extendedProps: {
            type: 'holiday',
            originalId: holiday.id,
            start_date: startDate,
            end_date: endDate,
          },
        };
      });

      res.json([...formattedEvents, ...formattedHolidays]);
    } catch (error) {
      console.error('Error fetching calendar data:', error);
      res.status(500).json({ message: 'Error fetching calendar data', error: error.message });
    }
  },

  async create(req, res) {
    try {
      if (!requireAdmin(req, res)) return;
      const { type, title, start_date, end_date } = req.body;
      const name = String(title || '').trim();
      if (!['event', 'holiday'].includes(type)) {
        return res.status(400).json({ message: 'Type must be "event" or "holiday".' });
      }
      const range = validateRange(name, start_date, end_date);
      if (range.error) return res.status(400).json({ message: range.error });
      if (type === 'holiday' && await hasDuplicateHoliday(name, range.startISO, range.endISO)) {
        return res.status(409).json({
          message: 'A holiday with this name and date range already exists.',
        });
      }

      const data = type === 'event'
        ? await AcademicCalendar.create({
          event_name: name,
          start_date: range.startISO,
          end_date: range.endISO,
          start_day: getWeekday(range.startISO),
          end_day: getWeekday(range.endISO),
        })
        : await HolidayList.create({
          holiday: name,
          date: range.startISO,
          end_date: range.endISO,
          day: getWeekday(range.startISO),
        });

      res.status(201).json({ message: `${type === 'event' ? 'Event' : 'Holiday'} created successfully`, data });
    } catch (error) {
      console.error('Error creating calendar record:', error);
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({
          message: 'A holiday with this name and date range already exists.',
        });
      }
      res.status(500).json({ message: 'Error creating calendar record', error: error.message });
    }
  },

  async update(req, res) {
    try {
      if (!requireAdmin(req, res)) return;
      const { type, title, start_date, end_date } = req.body;
      if (!['event', 'holiday'].includes(type)) {
        return res.status(400).json({ message: 'Type must be "event" or "holiday".' });
      }
      const name = String(title || '').trim();
      const range = validateRange(name, start_date, end_date);
      if (range.error) return res.status(400).json({ message: range.error });
      if (
        type === 'holiday' &&
        await hasDuplicateHoliday(name, range.startISO, range.endISO, req.params.id)
      ) {
        return res.status(409).json({
          message: 'A holiday with this name and date range already exists.',
        });
      }

      const model = type === 'event' ? AcademicCalendar : HolidayList;
      const record = await model.findByPk(req.params.id);
      if (!record) return res.status(404).json({ message: `${type} not found.` });

      const values = type === 'event'
        ? {
          event_name: name,
          start_date: range.startISO,
          end_date: range.endISO,
          start_day: getWeekday(range.startISO),
          end_day: getWeekday(range.endISO),
        }
        : {
          holiday: name,
          date: range.startISO,
          end_date: range.endISO,
          day: getWeekday(range.startISO),
        };
      await record.update(values);
      res.json({ message: `${type === 'event' ? 'Event' : 'Holiday'} updated successfully`, data: record });
    } catch (error) {
      console.error('Error updating calendar record:', error);
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({
          message: 'A holiday with this name and date range already exists.',
        });
      }
      res.status(500).json({ message: 'Error updating calendar record', error: error.message });
    }
  },

  async delete(req, res) {
    try {
      if (!requireAdmin(req, res)) return;
      const { type } = req.query;
      if (!['event', 'holiday'].includes(type)) {
        return res.status(400).json({ message: 'Type must be "event" or "holiday".' });
      }
      const model = type === 'event' ? AcademicCalendar : HolidayList;
      const deleted = await model.destroy({ where: { id: req.params.id } });
      if (!deleted) return res.status(404).json({ message: `${type} not found.` });
      res.json({ message: `${type === 'event' ? 'Event' : 'Holiday'} deleted successfully` });
    } catch (error) {
      console.error('Error deleting calendar record:', error);
      res.status(500).json({ message: 'Error deleting calendar record', error: error.message });
    }
  },
};

module.exports = calendarController;
