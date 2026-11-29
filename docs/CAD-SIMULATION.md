# CAD and simulation direction

## Implemented foundation

`src/cad-study/scad.js` exports `exportOpenScad(scene, {units: 'mm'})`.
It validates the existing bounded data-only contract and generates deterministic
OpenSCAD source for boxes, cylinders and extruded profiles at their rest pose.
No authored code, label interpolation, file imports, network or new dependencies.
Units must be declared by the caller because v1 has no units metadata. Coordinates
remain Y-up, rotations match the Three.js viewer, and groups remain at rest.
This is a library API, not yet an export button in consuming hosts.

This is conceptual geometry, not manufacturing-ready CAD. It adds neither SCAD
execution/import nor CSG editing, dimensions, tolerances, STEP/B-rep, PCB layouts,
constraint solving or structural verification. Invalid/self-crossing polygons
are not repaired; downstream OpenSCAD can refuse geometrically invalid profiles.

## Priority: mechatronics

Keep three separate layers:

1. **Presentation:** existing deliberate illustrative paths and rotations.
2. **Kinematics:** explicit hinge/slider/fixed joints, limits, travel, assembly
   frames, measurement and interference inspection. Paths are not physical joints.
3. **Dynamics:** opt-in masses, inertia, colliders, gravity, friction, actuator
   forces/torques, springs, damping and fixed simulation time steps.

Next useful slices are explicit scene units and dimensions; assembly/body and
joint contracts; part lists and mechanism examples; then a physics adapter.
Use synthetic servo linkage, slider/spring, latch and enclosure studies first.
Do not silently derive engineering properties from presentation colors, opacity,
animation paths or arbitrary decorative geometry. Record assumed versus measured
parameters, solver version/settings and the originating geometry revision.

## Is a physics engine justified?

**Selection policy:** prioritize established, successful open-source alternatives
over proprietary engines or hosted-only services. Assess maintained releases,
real downstream adoption, documentation, bindings and portability—not star counts
alone. Review the exact selected engine/binding versions, SPDX licenses, notices
and redistribution obligations before vendoring. All shortlisted engines below
are open-source projects; browser bindings must be evaluated separately.

Yes, for travel limits, gravity, contact, approximate actuator behavior and
interactive mechanism exploration. Not for claiming a lock is secure, a part is
strong enough, or electronics are safe. Rigid-body simulation is not FEM, SPICE,
electromagnetics, thermal analysis or a manufacturing tolerance stack-up.

The following is a provisional shortlist based on established capabilities, not
a fresh popularity ranking or measured bundle/runtime comparison. External
documentation lookup was blocked by authentication during this work.

| Candidate | Fit | Trade-off / role |
|---|---|---|
| [Rapier](https://rapier.rs/) | Browser-first JS/WASM rigid bodies, collision and joints; Rust integration also possible | Preferred first benchmark. Keep WASM lazy-loaded and outside ordinary document rendering. Validate mechanism stability and motor behavior on actual fixtures. |
| [Jolt](https://github.com/jrouwe/JoltPhysics) / [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) | Established game-physics engine with a browser WASM binding and constraints | Strong alternative; assess binding maintenance, initialization, artifact sizes and deployment complexity rather than assuming it is lightweight. |
| [MuJoCo](https://github.com/google-deepmind/mujoco) | Robotics-oriented joints, actuators and contact | Prefer when articulated mechanism/control experiments outweigh browser simplicity. Native/headless workflows are a natural evaluation target; verify any browser binding separately. |
| [Bullet](https://github.com/bulletphysics/bullet3) / Ammo.js | Long-established robotics/game ecosystem with a browser port | Useful for compatibility; verify port freshness and API ergonomics before choosing for a new browser integration. |
| [cannon-es](https://github.com/pmndrs/cannon-es) | JS-only demonstrators without WASM initialization | Consider for simple teaching scenes, not the default for demanding mechanical constraints. |

Do not load multiple engines initially. Use an adapter boundary and choose one
from benchmark evidence. No engine has been installed by this change.

Open-source-first ordering: Rapier for the first browser prototype; Jolt as the
comparison; MuJoCo when robotics/control requirements justify it. Keep established
OpenSCAD/FreeCAD, ngspice and IFC tooling as domain-specific integration targets,
not reasons to build replacement CAD, circuit or BIM engines in this renderer.

## Resource and correctness gates before adoption

- Compare actual compressed transfer, WASM compilation/init and memory on desktop
  and a representative low-end Android device; do not invent universal sizes.
- Start with 10–50 moving bodies and primitive/convex collision shapes; avoid
  dynamic concave render meshes. Treat those numbers as a benchmark workload,
  not a proven capacity limit.
- Run simulation in a worker where practical, with fixed timestep, bounded
  substeps, pause/reset/single-step and a maximum work budget. Rendering and
  simulation rates must be independent; never catch up an unbounded hidden-tab gap.
- Choose explicit conversion from declared CAD millimetres to SI meters,
  kilograms and seconds. Test inertia/torque conversions as well as positions.
- Test hinge/slider limits, motor stall, spring settling, contact jitter,
  tunneling, energy drift and repeatability under a documented tolerance.
- Bound bodies, joints, contacts, imported bytes and mesh complexity; dispose
  worker/WASM resources. Never execute uploaded JS or SCAD as host code.
- Failure leaves the static viewer usable and explains the missing simulation.
  Simulation results remain local unless a user explicitly exports them.

## Other popular contexts

- **Electronics:** enclosure/board/component keep-outs first; separate SPICE
  integration later (for example ngspice), with explicit electrical models.
- **Mechanics/fabrication:** dimensions, fit/clearance and assembly relationships;
  OpenSCAD generation now, native OpenSCAD or FreeCAD tooling as optional later
  adapters. Arbitrary imported source needs isolation and resource limits.
- **Architecture/construction:** explicit units, levels, sections and component
  quantities before IFC/BIM interchange. Structural analysis requires a dedicated
  solver and qualified interpretation, not game-physics stability.
- **Visualization/education:** named views, section/exploded inspection and local
  glTF export are useful independently of dynamics.

These are staged directions, not claims of implemented support.
