// src/constants/navUtils.js

/**
 * Checks if a navigation child is active given the current pathname.
 * Handles activePrefixes and prefix matching.
 */
export const isChildActive = (child, pathname) => {
  const prefixes = child.activePrefixes ?? [child.href];
  return prefixes.some(p => p === pathname || (p !== '/' && pathname.startsWith(p + '/')));
};

/**
 * Finds the navigation group containing a child active for the pathname.
 */
export const findActiveGroup = (navData, pathname) =>
  navData.find(item => item.type === 'group' && item.children.some(c => isChildActive(c, pathname)));

/**
 * Picks the landing href for a group based on the user's role.
 */
export const pickLandingHref = (group, role) =>
  (group.children.find(c => c.roles?.includes(role) && c.landingRoles?.includes(role))
   ?? group.children.find(c => c.roles?.includes(role))
   ?? group.children[0]).href;
