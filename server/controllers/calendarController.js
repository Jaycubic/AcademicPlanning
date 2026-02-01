const AcademicCalendar = require('../models/AcademicCalendar');
const HolidayList = require('../models/HolidayList');

// Colors
const EVENT_COLOR = '#3182ce'; // Chakra Blue 500
const HOLIDAY_COLOR = '#e53e3e'; // Chakra Red 500

const calendarController = {
  // Get all records (both events and holidays)
  getAll: async (req, res) => {
    try {
      const events = await AcademicCalendar.findAll();
      const holidays = await HolidayList.findAll();

      const formattedEvents = events.map(event => {
        const eventObj = {
          id: `event-${event.id}`, // Unique ID for frontend
          originalId: event.id,
          title: event.event_name,
          start: event.start_date,
          allDay: true, // Explicitly set for DATEONLY
          backgroundColor: EVENT_COLOR,
          borderColor: EVENT_COLOR,
          extendedProps: {
            type: 'event',
            start_day: event.start_day,
            end_day: event.end_day
          }
        };

        // Only add end date if it differs from start date and exists
        if (event.end_date && event.end_date !== event.start_date) {
           // FullCalendar end date is exclusive, so add 1 day
           eventObj.end = new Date(new Date(event.end_date).getTime() + 86400000).toISOString().split('T')[0];
        }

        return eventObj;
      });

      const formattedHolidays = holidays.map(holiday => ({
        id: `holiday-${holiday.id}`,
        originalId: holiday.id,
        title: holiday.holiday,
        start: holiday.date,
        allDay: true,
        backgroundColor: HOLIDAY_COLOR,
        borderColor: HOLIDAY_COLOR,
        extendedProps: {
          type: 'holiday',
          day: holiday.day
        }
      }));

      res.json([...formattedEvents, ...formattedHolidays]);
    } catch (error) {
      console.error('Error fetching calendar data:', error);
      res.status(500).json({ message: 'Error fetching calendar data', error: error.message });
    }
  },

  // Create new record
  create: async (req, res) => {
    try {
      const { type, ...data } = req.body;
      
      if (type === 'event') {
        // Sanitize end_date: convert empty string to null
        const end_date = data.end_date === '' ? null : data.end_date;

        const newEvent = await AcademicCalendar.create({
          event_name: data.event_name,
          start_date: data.start_date,
          end_date: end_date,
          start_day: data.start_day,
          end_day: data.end_day
        });
        res.status(201).json({ message: 'Event created successfully', data: newEvent });
      } else if (type === 'holiday') {
        const newHoliday = await HolidayList.create({
          holiday: data.holiday,
          date: data.date,
          day: data.day
        });
        res.status(201).json({ message: 'Holiday created successfully', data: newHoliday });
      } else {
        res.status(400).json({ message: 'Invalid type. Must be "event" or "holiday".' });
      }
    } catch (error) {
      console.error('Error creating record:', error);
      res.status(500).json({ message: 'Error creating record', error: error.message });
    }
  },

  // Update record
  update: async (req, res) => {
    try {
      const { id } = req.params; 
      
      const { type, ...data } = req.body;

      if (!type) {
        return res.status(400).json({ message: 'Type is required for update' });
      }

      if (type === 'event') {
        const event = await AcademicCalendar.findByPk(id);
        if (!event) return res.status(404).json({ message: 'Event not found' });
        
        // Sanitize end_date
        const end_date = data.end_date === '' ? null : data.end_date;
        
        await event.update({
            ...data,
            end_date: end_date
        });
        res.json({ message: 'Event updated successfully', data: event });
      } else if (type === 'holiday') {
        const holiday = await HolidayList.findByPk(id);
        if (!holiday) return res.status(404).json({ message: 'Holiday not found' });
        await holiday.update(data);
        res.json({ message: 'Holiday updated successfully', data: holiday });
      } else {
        res.status(400).json({ message: 'Invalid type' });
      }
    } catch (error) {
      console.error('Error updating record:', error);
      res.status(500).json({ message: 'Error updating record', error: error.message });
    }
  },

  // Delete record
  delete: async (req, res) => {
    try {
      const { id } = req.params;
      const { type } = req.query; // Pass type as query param: ?type=event

      if (!type) {
        return res.status(400).json({ message: 'Type is required for deletion (query param)' });
      }

      if (type === 'event') {
        const deleted = await AcademicCalendar.destroy({ where: { id } });
        if (!deleted) return res.status(404).json({ message: 'Event not found' });
        res.json({ message: 'Event deleted successfully' });
      } else if (type === 'holiday') {
        const deleted = await HolidayList.destroy({ where: { id } });
        if (!deleted) return res.status(404).json({ message: 'Holiday not found' });
        res.json({ message: 'Holiday deleted successfully' });
      } else {
        res.status(400).json({ message: 'Invalid type' });
      }
    } catch (error) {
      console.error('Error deleting record:', error);
      res.status(500).json({ message: 'Error deleting record', error: error.message });
    }
  }
};

module.exports = calendarController;
