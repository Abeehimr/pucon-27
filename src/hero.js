const links = [...document.querySelectorAll('.section-index a')];
const sections = links.map(link => document.querySelector(link.hash));
function updateSection() {
  const index = sections.findLastIndex(section => section.getBoundingClientRect().top <= window.innerHeight * 0.4);
  links.forEach((link, i) => {
    if (i === Math.max(index, 0)) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
window.addEventListener('scroll', updateSection, { passive: true });
window.addEventListener('resize', updateSection);
updateSection();
