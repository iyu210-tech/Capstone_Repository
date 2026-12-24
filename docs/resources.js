/* Free external reading for a topic. Official syllabus pages, open textbooks,
   and simulations. Nothing here is a past-paper archive. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var h = Slime.ui.h;

  var LINKS = [
    { subjects: ["math"], name: "Mathematics: analysis and approaches", url: "https://www.ibo.org/programmes/diploma-programme/curriculum/mathematics/mathematics-analysis-and-approaches/", note: "Official IB course page." },
    { subjects: ["physics"], name: "Physics", url: "https://www.ibo.org/programmes/diploma-programme/curriculum/sciences/physics/", note: "Official IB course page." },
    { subjects: ["chemistry"], name: "Chemistry", url: "https://www.ibo.org/programmes/diploma-programme/curriculum/sciences/chemistry/", note: "Official IB course page." },
    { subjects: ["math", "physics", "chemistry"], name: "PhET Interactive Simulations", url: "https://phet.colorado.edu/", note: "Free simulations from the University of Colorado." },

    { subjects: ["math"], clusters: ["num"], name: "Khan Academy: Algebra 1", url: "https://www.khanacademy.org/math/algebra", note: "Powers, exponents, and number work." },
    { subjects: ["math"], clusters: ["fun"], name: "Desmos graphing calculator", url: "https://www.desmos.com/calculator", note: "Sketch a function before you trust the algebra." },
    { subjects: ["math"], clusters: ["fun"], name: "Khan Academy: Algebra 2", url: "https://www.khanacademy.org/math/algebra2", note: "Functions, logs, and transformations." },
    { subjects: ["math"], clusters: ["geo"], name: "Khan Academy: Trigonometry", url: "https://www.khanacademy.org/math/trigonometry", note: "Triangles, identities, and radians." },
    { subjects: ["math"], clusters: ["sta"], name: "Khan Academy: Statistics and probability", url: "https://www.khanacademy.org/math/statistics-probability", note: "Distributions, tests, and regression." },
    { subjects: ["math"], clusters: ["cal"], name: "Paul's Online Math Notes", url: "https://tutorial.math.lamar.edu/", note: "Worked calculus notes." },
    { subjects: ["math"], clusters: ["cal"], name: "OpenStax Calculus Volume 1", url: "https://openstax.org/details/books/calculus-volume-1", note: "A free calculus textbook." },
    { subjects: ["math"], clusters: ["cal"], name: "3Blue1Brown: Calculus", url: "https://www.3blue1brown.com/topics/calculus", note: "Short visual essays on the main ideas." },

    { subjects: ["physics"], clusters: ["A"], name: "The Physics Classroom: 1-D kinematics", url: "https://www.physicsclassroom.com/class/1DKin", note: "Motion graphs and the equations of motion." },
    { subjects: ["physics"], clusters: ["A"], name: "PhET: Projectile Motion", url: "https://phet.colorado.edu/en/simulations/projectile-motion", note: "Launch angle, speed, and air resistance." },
    { subjects: ["physics"], clusters: ["B"], name: "The Physics Classroom: Thermal physics", url: "https://www.physicsclassroom.com/class/thermalP", note: "Heat and temperature." },
    { subjects: ["physics"], clusters: ["C"], name: "PhET: Waves Intro", url: "https://phet.colorado.edu/en/simulations/waves-intro", note: "Frequency, wavelength, and amplitude." },
    { subjects: ["physics"], clusters: ["C"], name: "PhET: Masses and Springs", url: "https://phet.colorado.edu/en/simulations/masses-and-springs", note: "Mass, spring constant, and period." },
    { subjects: ["physics"], clusters: ["D"], name: "HyperPhysics", url: "http://hyperphysics.phy-astr.gsu.edu/hbase/index.html", note: "Short reference pages, with the formula and a diagram." },
    { subjects: ["physics"], clusters: ["E"], name: "PhET: Alpha Decay", url: "https://phet.colorado.edu/en/simulations/alpha-decay", note: "Random decay beside a smooth half-life curve." },
    { subjects: ["physics"], name: "OpenStax University Physics Volume 1", url: "https://openstax.org/details/books/university-physics-volume-1", note: "A free textbook for mechanics and waves." },

    { subjects: ["chemistry"], clusters: ["S1"], name: "PhET: Build an Atom", url: "https://phet.colorado.edu/en/simulations/build-an-atom", note: "Protons, neutrons, electrons, and the symbol." },
    { subjects: ["chemistry"], clusters: ["S1"], name: "Chemguide: electronic structure", url: "https://www.chemguide.co.uk/atoms/properties/elstructs.html", note: "Orbitals and the order they fill." },
    { subjects: ["chemistry"], clusters: ["S2"], name: "Chemguide: bonding menu", url: "https://www.chemguide.co.uk/atoms/bondingmenu.html", note: "Ionic, covalent, and intermolecular bonds." },
    { subjects: ["chemistry"], clusters: ["R1"], name: "Chemguide: energetics menu", url: "https://www.chemguide.co.uk/physical/energeticsmenu.html", note: "Enthalpy, Hess's law, and bond enthalpies." },
    { subjects: ["chemistry"], clusters: ["R1"], name: "Chemguide: entropy menu", url: "https://www.chemguide.co.uk/physical/entropymenu.html", note: "Entropy and Gibbs free energy." },
    { subjects: ["chemistry"], clusters: ["R2"], name: "PhET: Gas Properties", url: "https://phet.colorado.edu/en/simulations/gas-properties", note: "Speed distributions and temperature." },
    { subjects: ["chemistry"], clusters: ["R2"], name: "PhET: Reactions and Rates", url: "https://phet.colorado.edu/en/simulations/reactions-and-rates", note: "Activation energy and the fraction that reacts." },
    { subjects: ["chemistry"], clusters: ["R2"], name: "Chemguide: equilibria menu", url: "https://www.chemguide.co.uk/physical/equilibmenu.html", note: "Equilibrium constants and Le Chatelier." },
    { subjects: ["chemistry"], name: "OpenStax Chemistry 2e", url: "https://openstax.org/details/books/chemistry-2e", note: "A free chemistry textbook." }
  ];

  function forNode(node) {
    if (!node) return [];
    return LINKS.filter(function (r) {
      if (r.subjects.indexOf(node.subject) === -1) return false;
      if (r.clusters && r.clusters.indexOf(node.cluster) === -1) return false;
      return true;
    }).sort(function (a, b) {
      return (a.clusters ? 0 : 1) - (b.clusters ? 0 : 1);
    });
  }

  function item(r) {
    return h("li",
      h("a", { href: r.url, target: "_blank", rel: "noopener noreferrer" }, r.name),
      r.note ? h("span.resource-note", r.note) : null);
  }

  function list(node, limit) {
    var links = forNode(node).slice(0, limit || 6);
    if (!links.length) return null;
    return h("ul.resource-list", links.map(item));
  }

  Slime.resources = { forNode: forNode, list: list };
})();
