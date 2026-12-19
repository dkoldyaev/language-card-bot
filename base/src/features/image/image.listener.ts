import { appEvents, type DefinitionAddedPayload, Events, type ImageAddedPayload } from '../../core/events';
import { publishEvent } from '../event_bus/event_bus.service';
import type { DefinitionImagesLoadedEvent } from '../event_bus/event_bus.type';
import { enqueueFetchImages } from './image.queue';

// 1. Trigger: As soon as a definition is added, queue it for the next batch of image searches,
// unless it came with the pictures a preset found for it
appEvents.on(Events.DEFINITION_ADDED, async (payload: DefinitionAddedPayload) => {
  if (payload.imagesSearched) return;
  try {
    await enqueueFetchImages(payload.userId, [
      {
        definitionId: payload.definitionId,
        username: payload.username,
        wordId: payload.wordId,
      },
    ]);
  } catch (error) {
    console.error('Error in DEFINITION_ADDED image listener (BullMQ):', error);
  }
});

// 2. Trigger: Send Mercure event when images are loaded
appEvents.on(Events.IMAGE_ADDED, async (payload: ImageAddedPayload) => {
  if (!payload.username) return;

  try {
    const event: DefinitionImagesLoadedEvent = {
      version: 'v1',
      type: 'definition_images_loaded',
      wordId: payload.wordId,
      definitions: payload.definitions,
    };
    await publishEvent(payload.username, event);
  } catch (error) {
    console.error('Error in IMAGE_ADDED listener (Mercure):', error);
  }
});
